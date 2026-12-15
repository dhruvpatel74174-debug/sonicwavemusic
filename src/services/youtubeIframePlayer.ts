export type YtPlayerStatus = 'unstarted' | 'ended' | 'playing' | 'paused' | 'buffering' | 'cued';

export interface YtControllerCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onStatusChange: (status: YtPlayerStatus) => void;
  onError: (code: number) => void;
}

interface YTPlayerInstance {
  loadVideoById: (options: { videoId: string; startSeconds?: number } | string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  isMuted?: () => boolean;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    elementId: string | HTMLElement,
    options: {
      height?: string | number;
      width?: string | number;
      videoId?: string;
      host?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
        onError?: (event: { data: number; target: YTPlayerInstance }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YT_API_SCRIPT_SRC = 'https://www.youtube.com/iframe_api';
const CONTAINER_ID = 'sonicwave-yt-audio-host';

let apiLoadPromise: Promise<YTGlobal> | null = null;

function loadYouTubeIframeApi(): Promise<YTGlobal> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (apiLoadPromise) return apiLoadPromise;

  apiLoadPromise = new Promise<YTGlobal>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      apiLoadPromise = null;
      reject(new Error('YouTube IFrame API load timeout'));
    }, 10000);

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      try {
        prevReady?.();
      } catch {}
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        apiLoadPromise = null;
        reject(new Error('YouTube IFrame API did not initialize'));
      }
    };

    const existing = document.querySelector(`script[src="${YT_API_SCRIPT_SRC}"]`);
    if (!existing) {
      const script = document.createElement('script');
      script.src = YT_API_SCRIPT_SRC;
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        apiLoadPromise = null;
        reject(new Error('Failed to load YouTube IFrame API script'));
      };
      document.head.appendChild(script);
    }
  });

  return apiLoadPromise;
}

function ensureHiddenMountElement(): HTMLElement {
  let host = document.getElementById(CONTAINER_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = CONTAINER_ID;
    host.setAttribute('aria-hidden', 'true');
    // Keep 1x1px inside viewport so mobile Chrome/Safari never throttles or auto-mutes offscreen iframe
    host.style.position = 'fixed';
    host.style.left = '0px';
    host.style.top = '0px';
    host.style.width = '1px';
    host.style.height = '1px';
    host.style.opacity = '0.01';
    host.style.pointerEvents = 'none';
    host.style.overflow = 'hidden';
    host.style.zIndex = '-1';
    const target = document.createElement('div');
    target.id = `${CONTAINER_ID}-player`;
    host.appendChild(target);
    document.body.appendChild(host);
  }
  const inner = document.getElementById(`${CONTAINER_ID}-player`);
  if (inner) return inner;
  const fresh = document.createElement('div');
  fresh.id = `${CONTAINER_ID}-player`;
  host.appendChild(fresh);
  return fresh;
}

class YouTubeIframeController {
  private player: YTPlayerInstance | null = null;
  private readyPromise: Promise<YTPlayerInstance> | null = null;
  private callbacks: YtControllerCallbacks | null = null;
  private syncTimer: number | null = null;
  private active = false;
  private userPaused = false;
  private currentStatus: YtPlayerStatus = 'unstarted';
  private desiredVolume = 85;
  private desiredMuted = false;
  private desiredRate = 1;

  public setCallbacks(callbacks: YtControllerCallbacks): void {
    this.callbacks = callbacks;
  }

  public getStatus(): YtPlayerStatus {
    return this.currentStatus;
  }

  public warmUp(): void {
    if (typeof window === 'undefined') return;
    void this.ensurePlayer().catch(() => {});
  }

  private enforceAudioOutput(target: YTPlayerInstance): void {
    try {
      if (this.desiredMuted) {
        target.mute();
      } else {
        target.unMute();
        target.setVolume(Math.max(10, this.desiredVolume));
      }
    } catch {}
  }

  private mapState(state: number): YtPlayerStatus {
    switch (state) {
      case 0:
        return 'ended';
      case 1:
        return 'playing';
      case 2:
        return 'paused';
      case 3:
        return 'buffering';
      case 5:
        return 'cued';
      default:
        return 'unstarted';
    }
  }

  private startSyncTicker(): void {
    this.stopSyncTicker();
    this.syncTimer = window.setInterval(() => {
      if (!this.active || !this.player || !this.callbacks) return;
      try {
        if (!this.desiredMuted && this.player.isMuted?.()) {
          this.player.unMute();
          this.player.setVolume(Math.max(10, this.desiredVolume));
        }
        const currentTime = Number(this.player.getCurrentTime?.() || 0);
        const duration = Number(this.player.getDuration?.() || 0);
        if (Number.isFinite(currentTime) && Number.isFinite(duration)) {
          this.callbacks.onTimeUpdate(Math.max(0, currentTime), Math.max(0, duration));
        }
      } catch {}
    }, 350);
  }

  private stopSyncTicker(): void {
    if (this.syncTimer !== null) {
      window.clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private async ensurePlayer(): Promise<YTPlayerInstance> {
    if (this.player) return this.player;
    if (this.readyPromise) return this.readyPromise;

    this.readyPromise = (async () => {
      const YT = await loadYouTubeIframeApi();
      const mountEl = ensureHiddenMountElement();

      return new Promise<YTPlayerInstance>((resolve, reject) => {
        const timeout = window.setTimeout(() => {
          this.readyPromise = null;
          reject(new Error('YouTube player ready timeout'));
        }, 10000);

        const isLocalhost =
          typeof window !== 'undefined' &&
          (window.location.hostname === 'localhost' || window.location.protocol === 'capacitor:');

        const playerVars: Record<string, string | number> = {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          enablejsapi: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
        };

        if (!isLocalhost && typeof window !== 'undefined') {
          playerVars.origin = window.location.origin;
        }

        const instance = new YT.Player(mountEl, {
          height: 1,
          width: 1,
          host: 'https://www.youtube.com',
          playerVars,
          events: {
            onReady: (ev) => {
              window.clearTimeout(timeout);
              this.player = ev.target;
              this.enforceAudioOutput(ev.target);
              resolve(ev.target);
            },
            onStateChange: (ev) => {
              if (!this.active) return;
              const status = this.mapState(ev.data);
              this.currentStatus = status;

              if (
                status === 'paused' &&
                !this.userPaused &&
                typeof document !== 'undefined' &&
                document.hidden
              ) {
                window.setTimeout(() => {
                  if (this.active && !this.userPaused) {
                    try {
                      this.enforceAudioOutput(ev.target);
                      ev.target.playVideo();
                    } catch {}
                  }
                }, 140);
                return;
              }

              if (status === 'playing') {
                this.enforceAudioOutput(ev.target);
                this.startSyncTicker();
                try {
                  ev.target.setPlaybackRate(this.desiredRate);
                  const d = Number(ev.target.getDuration?.() || 0);
                  const t = Number(ev.target.getCurrentTime?.() || 0);
                  if (Number.isFinite(d) && d > 0) {
                    this.callbacks?.onTimeUpdate(Math.max(0, t), d);
                  }
                } catch {}
              } else if (status === 'paused' || status === 'ended') {
                this.stopSyncTicker();
              }
              this.callbacks?.onStatusChange(status);
            },
            onError: (ev) => {
              if (!this.active) return;
              this.stopSyncTicker();
              this.callbacks?.onError(ev.data);
            },
          },
        });

        this.player = instance;
      });
    })();

    return this.readyPromise;
  }

  public async loadAndPlay(
    videoId: string,
    options: { volume: number; muted: boolean; playbackRate: number }
  ): Promise<void> {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      throw new Error('Invalid YouTube video ID');
    }

    this.desiredVolume = Math.round(Math.min(1, Math.max(0, options.volume)) * 100);
    this.desiredMuted = options.muted;
    this.desiredRate = options.playbackRate;
    this.active = true;
    this.userPaused = false;
    this.currentStatus = 'buffering';
    (window as any).__psUserPaused = false;
    (window as any).__psEnsureYt = this.ensurePlayingIfActive.bind(this);

    const player = await this.ensurePlayer();
    if (!this.active) return;

    try {
      this.enforceAudioOutput(player);
      player.loadVideoById({ videoId, startSeconds: 0 });
      player.setPlaybackRate(this.desiredRate);
      player.playVideo();

      window.setTimeout(() => {
        if (this.active && !this.userPaused && this.player) {
          this.enforceAudioOutput(this.player);
          if (this.player.getPlayerState?.() !== 1) {
            try {
              this.player.playVideo();
            } catch {}
          }
        }
      }, 650);
      this.startSyncTicker();
    } catch {
      this.callbacks?.onError(-1);
    }
  }

  public play(): void {
    this.userPaused = false;
    (window as any).__psUserPaused = false;
    if (!this.active || !this.player) return;
    try {
      this.enforceAudioOutput(this.player);
      this.player.playVideo();
      this.startSyncTicker();
    } catch {}
  }

  public pause(): void {
    this.userPaused = true;
    (window as any).__psUserPaused = true;
    if (!this.player) return;
    try {
      this.player.pauseVideo();
      this.stopSyncTicker();
    } catch {}
  }

  public stop(): void {
    this.active = false;
    this.currentStatus = 'unstarted';
    this.stopSyncTicker();
    if (!this.player) return;
    try {
      this.player.stopVideo();
    } catch {}
  }

  public seekTo(seconds: number): void {
    if (!this.active || !this.player || !Number.isFinite(seconds)) return;
    try {
      this.player.seekTo(Math.max(0, seconds), true);
      const d = Number(this.player.getDuration?.() || 0);
      this.callbacks?.onTimeUpdate(Math.max(0, seconds), Number.isFinite(d) ? d : 0);
    } catch {}
  }

  public setVolume(vol01: number, muted: boolean): void {
    this.desiredVolume = Math.round(Math.min(1, Math.max(0, vol01)) * 100);
    this.desiredMuted = muted;
    if (!this.player) return;
    this.enforceAudioOutput(this.player);
  }

  public setPlaybackRate(rate: number): void {
    this.desiredRate = rate;
    if (!this.player) return;
    try {
      this.player.setPlaybackRate(rate);
    } catch {}
  }

  public getCurrentTime(): number {
    if (!this.active || !this.player) return 0;
    try {
      const t = Number(this.player.getCurrentTime?.() || 0);
      return Number.isFinite(t) ? Math.max(0, t) : 0;
    } catch {
      return 0;
    }
  }

  public getDuration(): number {
    if (!this.active || !this.player) return 0;
    try {
      const d = Number(this.player.getDuration?.() || 0);
      return Number.isFinite(d) ? Math.max(0, d) : 0;
    } catch {
      return 0;
    }
  }

  public ensurePlayingIfActive(): void {
    if (!this.active || this.userPaused || !this.player) return;
    try {
      this.enforceAudioOutput(this.player);
      const state = this.player.getPlayerState?.();
      if (state === 2 || state === 5 || state === -1) {
        this.player.playVideo();
      }
    } catch {}
  }
}

export const youtubeIframeController = new YouTubeIframeController();

if (typeof window !== 'undefined') {
  window.setTimeout(() => youtubeIframeController.warmUp(), 300);

  if (!(window as any).__psBgResume) {
    (window as any).__psBgResume = true;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        window.setTimeout(() => youtubeIframeController.ensurePlayingIfActive(), 160);
        window.setTimeout(() => youtubeIframeController.ensurePlayingIfActive(), 550);
      }
    });
  }
}
