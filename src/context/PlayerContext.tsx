import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AudioQuality,
  EqualizerPresetId,
  PlaybackSpeed,
  RepeatMode,
  SleepTimerMode,
  Track,
} from '../types/music';
import {
  fetchRelatedTracks,
  isTrackPlayable,
  resolvePlayableStream,
  ResolvedStreamResult,
  resolveYouTubeAudioStreams,
} from '../services/saavnApi';
import { youtubeIframeController } from '../services/youtubeIframePlayer';
import { backgroundAudioKeepAlive } from '../services/backgroundAudioKeepAlive';
import { upgradeToHttpsUrl } from '../utils/security';
import { useGuest } from './GuestContext';
import { addRecentlyPlayed } from '../utils/recentlyPlayed';

export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;
export const EQ_LABELS = ['60Hz', '230Hz', '910Hz', '3.6kHz', '14kHz'] as const;

export const EQ_PRESETS: Record<
  Exclude<EqualizerPresetId, 'custom'>,
  { label: string; gains: number[] }
> = {
  normal: { label: 'Normal', gains: [0, 0, 0, 0, 0] },
  bass_boost: { label: 'Bass Boost', gains: [7, 5, 0, 1, 2] },
  pop: { label: 'Pop', gains: [-1, 2, 5, 4, -1] },
  rock: { label: 'Rock', gains: [5, 2, -1, 3, 5] },
  vocal: { label: 'Vocal', gains: [-2, 1, 5, 4, 1] },
};

interface NativeAndroidMediaBridge {
  playStream: (
    url: string,
    title: string,
    artist: string,
    album: string,
    artworkUrl: string,
    durationSec: number
  ) => void;
  pause: () => void;
  resume: () => void;
  seekTo: (positionSec: number) => void;
  setVolume: (volume: number) => void;
  setPlaybackSpeed: (speed: number) => void;
  stop: () => void;
  resolveYouTubeAudio?: (videoId: string) => string;
}

declare global {
  interface Window {
    AndroidMediaBridge?: NativeAndroidMediaBridge;
    __onNativeMediaState?: (
      state: 'playing' | 'paused' | 'buffering' | 'ended' | 'error',
      currentTimeSec: number,
      durationSec: number
    ) => void;
    __onNativeMediaAction?: (action: 'play' | 'pause' | 'next' | 'previous') => void;
    __handleAndroidBackButton?: () => boolean;
  }
}

function getNativeBridge(): NativeAndroidMediaBridge | null {
  if (typeof window === 'undefined') return null;
  if (window.AndroidMediaBridge) return window.AndroidMediaBridge;
  try {
    if (window.parent && (window.parent as Window).AndroidMediaBridge) {
      return (window.parent as Window).AndroidMediaBridge!;
    }
    if (window.top && (window.top as Window).AndroidMediaBridge) {
      return (window.top as Window).AndroidMediaBridge!;
    }
  } catch {}
  return null;
}

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getApiOrigin(): string {
  if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
    return window.location.origin;
  }
  return 'https://sonicwavemusic-2b6.pages.dev';
}

function wrapWithEdgeStreamProxy(rawUrl: string): string {
  if (!rawUrl || !rawUrl.startsWith('http')) return rawUrl;
  if (rawUrl.includes('/api/stream?proxy=')) return rawUrl;
  return `${getApiOrigin()}/api/stream?proxy=${encodeURIComponent(rawUrl)}`;
}

function toNativeStreamUrl(rawUrl: string): string {
  return rawUrl || '';
}

function buildNativeYtCandidates(ytStreams: string[]): string[] {
  const proxied = ytStreams.map((u) =>
    u.includes('googlevideo.com') ? wrapWithEdgeStreamProxy(u) : u
  );
  return [...ytStreams, ...proxied].filter(
    (u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx
  );
}

async function resolveFastAndEdgeYouTubeStreams(videoId: string): Promise<string[]> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return [];

  const bridge = getNativeBridge();
  if (bridge && typeof bridge.resolveYouTubeAudio === 'function') {
    try {
      const rawJson = bridge.resolveYouTubeAudio(videoId);
      if (rawJson && rawJson.startsWith('[')) {
        const parsed = JSON.parse(rawJson);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (u: unknown): u is string => typeof u === 'string' && u.startsWith('http')
          );
          if (valid.length > 0) return valid.slice(0, 6);
        }
      }
    } catch {}
  }

  const edgeCall = (async (): Promise<string[]> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(
        `${getApiOrigin()}/api/stream?v=${encodeURIComponent(videoId)}`,
        { signal: controller.signal }
      );
      if (!res.ok) throw new Error('Edge stream request failed');
      const data = await res.json();
      const urls = Array.isArray(data?.urls)
        ? data.urls.filter(
            (u: unknown): u is string => typeof u === 'string' && u.startsWith('http')
          )
        : [];
      if (urls.length === 0) throw new Error('Empty edge URLs');
      return urls;
    } finally {
      window.clearTimeout(timer);
    }
  })();

  const mirrorCall = (async (): Promise<string[]> => {
    const urls = await resolveYouTubeAudioStreams(videoId);
    if (!urls || urls.length === 0) throw new Error('Empty mirror URLs');
    return urls;
  })();

  try {
    return await Promise.any([edgeCall, mirrorCall]);
  } catch {
    return [];
  }
}

async function fetchEdgeFallbackRelatedTracks(
  seedTrack: Track,
  excludeIds: Set<string>,
  limit = 12
): Promise<Track[]> {
  const primaryArtist = seedTrack.artists?.[0]?.name?.trim() || '';
  const cleanTitle = seedTrack.title.replace(/\(.*?\)|\[.*?\]/g, '').trim();
  const query = primaryArtist
    ? `${primaryArtist} hit songs`
    : `${cleanTitle} similar songs`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `${getApiOrigin()}/api/stream?search=${encodeURIComponent(query)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const rawList = Array.isArray(data?.tracks) ? data.tracks : [];
    const mapped: Track[] = [];

    for (const item of rawList) {
      const vid = String(item?.videoId || '').trim();
      if (!/^[a-zA-Z0-9_-]{11}$/.test(vid)) continue;
      const trackId = `yt_${vid}`;
      if (excludeIds.has(trackId) || excludeIds.has(vid) || vid === seedTrack.videoId) continue;

      const artistName = String(item?.artist || primaryArtist || 'SonicWave').trim();
      mapped.push({
        id: trackId,
        title: String(item?.title || 'Recommended Track').trim(),
        album: 'Related Radio',
        albumId: '',
        artistText: artistName,
        artists: [{ id: `artist_${artistName.toLowerCase()}`, name: artistName }],
        duration: Number(item?.duration || 180),
        image: String(item?.image || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`),
        audioUrl: '',
        audioUrlHigh: '',
        audioUrlSaver: '',
        videoId: vid,
        source: 'youtube',
        needsResolve: true,
        qualityLabel: 'HQ Stream',
      } as Track);

      if (mapped.length >= limit) break;
    }

    return mapped;
  } catch {
    return [];
  } finally {
    window.clearTimeout(timer);
  }
}

interface PlayerContextValue {
  currentTrack: Track | null;
  userQueue: Track[];
  upNext: Track[];
  isPlaying: boolean;
  isLoadingAudio: boolean;
  isFetchingRadio: boolean;
  audioError: string | null;
  volume: number;
  isMuted: boolean;
  isShuffled: boolean;
  repeatMode: RepeatMode;
  playbackSpeed: PlaybackSpeed;
  audioQuality: AudioQuality;
  sleepTimerMode: SleepTimerMode;
  sleepTimerSecondsLeft: number | null;
  autoPlayRadio: boolean;
  eqEnabled: boolean;
  eqPreset: EqualizerPresetId;
  eqBands: number[];
  isNowPlayingOpen: boolean;
  isQueueDrawerOpen: boolean;
  isEqualizerOpen: boolean;
  toastMessage: string | null;
  setIsNowPlayingOpen: (open: boolean) => void;
  setIsQueueDrawerOpen: (open: boolean) => void;
  setIsEqualizerOpen: (open: boolean) => void;
  showToast: (message: string) => void;
  playTrack: (track: Track, list?: Track[]) => void;
  playTrackList: (tracks: Track[], startIndex?: number, shuffleStart?: boolean) => void;
  togglePlayPause: () => void;
  playNext: () => void;
  playPrevious: () => void;
  seekTo: (time: number) => void;
  setVolume: (vol: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  playNextTrack: (track: Track) => void;
  addToQueue: (track: Track) => void;
  moveUserQueueTrack: (index: number, direction: 'up' | 'down') => void;
  moveUpNextTrack: (index: number, direction: 'up' | 'down') => void;
  reorderUserQueue: (fromIndex: number, toIndex: number) => void;
  reorderUpNext: (fromIndex: number, toIndex: number) => void;
  removeFromUserQueue: (index: number) => void;
  removeFromUpNext: (index: number) => void;
  clearUserQueue: () => void;
  jumpToUserQueueIndex: (index: number) => void;
  jumpToUpNextIndex: (index: number) => void;
  setPlaybackSpeed: (speed: PlaybackSpeed) => void;
  setAudioQuality: (quality: AudioQuality) => void;
  setSleepTimer: (mode: SleepTimerMode) => void;
  setAutoPlayRadio: (enabled: boolean) => void;
  setEqEnabled: (enabled: boolean) => void;
  applyEqPreset: (preset: Exclude<EqualizerPresetId, 'custom'>) => void;
  setEqBandGain: (bandIndex: number, gainDb: number) => void;
  stopPlayback: () => void;
}

export interface PlayerProgressValue {
  currentTime: number;
  duration: number;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);
const PlayerProgressContext = createContext<PlayerProgressValue>({
  currentTime: 0,
  duration: 0,
});

function buildMediaSessionArtwork(imageUrl?: string): MediaImage[] {
  const safeImage = upgradeToHttpsUrl(imageUrl, true);
  if (safeImage) {
    return [
      { src: safeImage, sizes: '96x96', type: 'image/jpeg' },
      { src: safeImage, sizes: '192x192', type: 'image/jpeg' },
      { src: safeImage, sizes: '512x512', type: 'image/jpeg' },
    ];
  }
  const fallbackIcon =
    typeof window !== 'undefined' ? `${window.location.origin}/icon-512.png` : '/icon-512.png';
  return [
    { src: fallbackIcon, sizes: '96x96', type: 'image/png' },
    { src: fallbackIcon, sizes: '192x192', type: 'image/png' },
    { src: fallbackIcon, sizes: '512x512', type: 'image/png' },
  ];
}

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { recordRecentlyPlayed, resolvePlayableAudioUrl } = useGuest();

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const prefetchAudioRef = useRef<HTMLAudioElement | null>(null);
  const prefetchedTrackIdRef = useRef<string | null>(null);
  const syncStartedTrackIdRef = useRef<string | null>(null);
  const audioStallTimerRef = useRef<number | null>(null);
  const nativeStallTimerRef = useRef<number | null>(null);
  const fallbackUrlsRef = useRef<string[]>([]);
  const fallbackIdxRef = useRef<number>(0);
  const activeEngineRef = useRef<'native_android' | 'audio' | 'youtube_iframe'>('audio');
  const ytFallbackVideoIdsRef = useRef<string[]>([]);
  const ytFallbackIdxRef = useRef<number>(0);
  const volumeRef = useRef<number>(0.85);
  const isMutedRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(false);
  const userPausedRef = useRef<boolean>(false);
  const radioSeedIdRef = useRef<string | null>(null);

  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [playNonce, setPlayNonce] = useState(0);
  const [userQueue, setUserQueue] = useState<Track[]>([]);
  const [upNext, setUpNext] = useState<Track[]>([]);
  const [unshuffledUpNext, setUnshuffledUpNext] = useState<Track[]>([]);
  const [playHistory, setPlayHistory] = useState<Track[]>([]);
  const [originalContext, setOriginalContext] = useState<Track[]>([]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [isFetchingRadio, setIsFetchingRadio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [isShuffled, setIsShuffled] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');

  const [playbackSpeed, setPlaybackSpeedState] = useState<PlaybackSpeed>(1);
  const [audioQuality, setAudioQualityState] = useState<AudioQuality>('high');
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepTimerSecondsLeft, setSleepTimerSecondsLeft] = useState<number | null>(null);
  const [autoPlayRadio, setAutoPlayRadio] = useState<boolean>(true);

  const [eqEnabled, setEqEnabledState] = useState<boolean>(true);
  const [eqPreset, setEqPreset] = useState<EqualizerPresetId>('normal');
  const [eqBands, setEqBands] = useState<number[]>([...EQ_PRESETS.normal.gains]);

  const [isNowPlayingOpen, setIsNowPlayingOpenState] = useState(false);
  const [isQueueDrawerOpen, setIsQueueDrawerOpenState] = useState(false);
  const [isEqualizerOpen, setIsEqualizerOpenState] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isNowPlayingOpenRef = useRef(false);
  const isQueueDrawerOpenRef = useRef(false);
  const isEqualizerOpenRef = useRef(false);

  const setIsNowPlayingOpen = useCallback((open: boolean) => {
    isNowPlayingOpenRef.current = open;
    setIsNowPlayingOpenState(open);
    if (open && typeof window !== 'undefined') {
      try {
        window.history.pushState({ sonicwaveModal: 'now_playing' }, '');
      } catch {}
    }
  }, []);

  const setIsQueueDrawerOpen = useCallback((open: boolean) => {
    isQueueDrawerOpenRef.current = open;
    setIsQueueDrawerOpenState(open);
    if (open && typeof window !== 'undefined') {
      try {
        window.history.pushState({ sonicwaveModal: 'queue' }, '');
      } catch {}
    }
  }, []);

  const setIsEqualizerOpen = useCallback((open: boolean) => {
    isEqualizerOpenRef.current = open;
    setIsEqualizerOpenState(open);
    if (open && typeof window !== 'undefined') {
      try {
        window.history.pushState({ sonicwaveModal: 'equalizer' }, '');
      } catch {}
    }
  }, []);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2600);
  }, []);

  const currentTrackRef = useRef(currentTrack);
  const userQueueRef = useRef(userQueue);
  const upNextRef = useRef(upNext);
  const unshuffledUpNextRef = useRef(unshuffledUpNext);
  const originalContextRef = useRef(originalContext);
  const repeatModeRef = useRef(repeatMode);
  const isShuffledRef = useRef(isShuffled);
  const playbackSpeedRef = useRef(playbackSpeed);
  const audioQualityRef = useRef(audioQuality);
  const sleepTimerModeRef = useRef(sleepTimerMode);
  const autoPlayRadioRef = useRef(autoPlayRadio);
  const playHistoryRef = useRef(playHistory);
  const eqEnabledRef = useRef(eqEnabled);
  const eqBandsRef = useRef(eqBands);
  const consecutiveSkipCountRef = useRef(0);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const lastMediaPosSyncRef = useRef(0);

  const clearAudioStallTimer = useCallback(() => {
    if (audioStallTimerRef.current !== null) {
      window.clearTimeout(audioStallTimerRef.current);
      audioStallTimerRef.current = null;
    }
  }, []);

  const clearNativeStallTimer = useCallback(() => {
    if (nativeStallTimerRef.current !== null) {
      window.clearTimeout(nativeStallTimerRef.current);
      nativeStallTimerRef.current = null;
    }
  }, []);

  const silenceAllEnginesImmediately = useCallback(() => {
    clearAudioStallTimer();
    clearNativeStallTimer();
    const bridge = getNativeBridge();
    if (bridge) {
      try {
        bridge.pause();
      } catch {}
    }
    try {
      youtubeIframeController.stop();
    } catch {}
    try {
      backgroundAudioKeepAlive.stop();
    } catch {}
    if (audioRef.current) {
      try {
        audioRef.current.pause();
      } catch {}
    }
  }, [clearAudioStallTimer, clearNativeStallTimer]);

  const haltAllOtherEnginesExcept = useCallback(
    (keep: 'native_android' | 'audio' | 'youtube_iframe') => {
      if (keep !== 'native_android') {
        clearNativeStallTimer();
        const bridge = getNativeBridge();
        if (bridge) {
          try {
            bridge.pause();
          } catch {}
        }
      }
      if (keep !== 'youtube_iframe') {
        try {
          youtubeIframeController.stop();
        } catch {}
        try {
          backgroundAudioKeepAlive.stop();
        } catch {}
      }
      if (keep !== 'audio' && audioRef.current) {
        try {
          audioRef.current.pause();
        } catch {}
      }
    },
    [clearNativeStallTimer]
  );

  const startNativeTrack = useCallback(
    (bridge: NativeAndroidMediaBridge, track: Track, primaryUrl: string, backups: string[]) => {
      haltAllOtherEnginesExcept('native_android');
      clearNativeStallTimer();
      activeEngineRef.current = 'native_android';
      fallbackUrlsRef.current = backups;
      fallbackIdxRef.current = 0;

      nativeStallTimerRef.current = window.setTimeout(() => {
        if (
          activeEngineRef.current === 'native_android' &&
          currentTrackRef.current?.id === track.id &&
          currentTimeRef.current < 0.3
        ) {
          const nextBackups = fallbackUrlsRef.current;
          if (fallbackIdxRef.current < nextBackups.length) {
            const nextUrl = nextBackups[fallbackIdxRef.current];
            fallbackIdxRef.current += 1;
            if (nextUrl) {
              try {
                bridge.playStream(
                  nextUrl,
                  track.title,
                  track.artistText,
                  track.localizedSubtitle || track.album || 'SonicWave',
                  upgradeToHttpsUrl(track.image, true) || '',
                  track.duration || 0
                );
              } catch {}
            }
          }
        }
      }, 3000);

      try {
        bridge.setVolume(isMutedRef.current ? 0 : volumeRef.current);
        bridge.setPlaybackSpeed(playbackSpeedRef.current);
        bridge.playStream(
          primaryUrl,
          track.title,
          track.artistText,
          track.localizedSubtitle || track.album || 'SonicWave',
          upgradeToHttpsUrl(track.image, true) || '',
          track.duration || 0
        );
      } catch {}
    },
    [clearNativeStallTimer, haltAllOtherEnginesExcept]
  );

  const startPlaybackImmediatelyOnTap = useCallback(
    (track: Track) => {
                  if (activeEngineRef.current !== 'audio') {
        silenceAllEnginesImmediately();
      } else if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }




      const rawDirect =
        audioQualityRef.current === 'saver'
          ? track.audioUrlSaver || track.audioUrl || track.audioUrlHigh
          : track.audioUrlHigh || track.audioUrl || track.audioUrlSaver;
      const safeDirect = upgradeToHttpsUrl(rawDirect || '', true);

      const bridge = getNativeBridge();
      if (bridge) {
        if (safeDirect && safeDirect.startsWith('http') && !track.isLocal) {
          const primary = toNativeStreamUrl(safeDirect);
          const rawFallbacks = (track.fallbackAudioUrls || [])
            .map((u) => upgradeToHttpsUrl(u, true))
            .map((u) => (u ? toNativeStreamUrl(u) : ''))
            .filter((u): u is string => Boolean(u) && u !== primary);
          const proxied = wrapWithEdgeStreamProxy(safeDirect);
          if (proxied !== primary && !rawFallbacks.includes(proxied)) {
            rawFallbacks.push(proxied);
          }
          syncStartedTrackIdRef.current = track.id;
          startNativeTrack(bridge, track, primary, rawFallbacks);
        }
        return;
      }

      const audio = audioRef.current || (document.getElementById('sonicwave-native-audio') as HTMLAudioElement | null);
console.log('[SW DEBUG]', {
  title: track.title,
  hasAudioRef: Boolean(audioRef.current),
  hasDomAudio: Boolean(audio),
  rawDirect,
  safeDirect,
  isLocal: track.isLocal,
});
if (!audio || track.isLocal) return;
if (!safeDirect || !safeDirect.startsWith('http')) return;
      const proxiedPrimary = wrapWithEdgeStreamProxy(safeDirect);
      const rawFallbacks = (track.fallbackAudioUrls || [])
        .map((u) => upgradeToHttpsUrl(u, true))
        .filter((u): u is string => Boolean(u));
      // Direct URL first for instant playback & working seek/notification; proxy only as fallback
      const queue = [
        safeDirect,
        ...rawFallbacks,
        proxiedPrimary,
        ...rawFallbacks.map(wrapWithEdgeStreamProxy),
      ].filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);

      syncStartedTrackIdRef.current = track.id;
      activeEngineRef.current = 'audio';
      fallbackUrlsRef.current = queue.slice(1);
      fallbackIdxRef.current = 0;

      audio.muted = isMutedRef.current;
audio.volume = isMutedRef.current ? 0 : Math.min(1, Math.max(0, volumeRef.current));
if (audio.src !== safeDirect) {
  audio.src = safeDirect;
}
audio.playbackRate = playbackSpeedRef.current;
void audio.play().catch(() => {});
    },
    [silenceAllEnginesImmediately, startNativeTrack]
  );

  const syncMediaSessionPosition = useCallback(
    (position: number, dur: number, force = false) => {
      if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
      if (typeof navigator.mediaSession.setPositionState !== 'function') return;
      const now = Date.now();
      if (!force && now - lastMediaPosSyncRef.current < 1000) return;
      const safeDuration = Number.isFinite(dur) && dur > 0 ? dur : 0;
      if (safeDuration <= 0) return;
      const safePosition = Math.min(Math.max(0, Number.isFinite(position) ? position : 0), safeDuration);
      const safeRate =
        Number.isFinite(playbackSpeedRef.current) && playbackSpeedRef.current > 0
          ? playbackSpeedRef.current
          : 1;
      lastMediaPosSyncRef.current = now;
      try {
        navigator.mediaSession.setPositionState({
          duration: safeDuration,
          playbackRate: safeRate,
          position: safePosition,
        });
      } catch {}
    },
    []
  );

  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);
  useEffect(() => {
    userQueueRef.current = userQueue;
  }, [userQueue]);
  useEffect(() => {
    upNextRef.current = upNext;
  }, [upNext]);
  useEffect(() => {
    unshuffledUpNextRef.current = unshuffledUpNext;
  }, [unshuffledUpNext]);
  useEffect(() => {
    originalContextRef.current = originalContext;
  }, [originalContext]);
  useEffect(() => {
    repeatModeRef.current = repeatMode;
  }, [repeatMode]);
  useEffect(() => {
    isShuffledRef.current = isShuffled;
  }, [isShuffled]);
  useEffect(() => {
    playbackSpeedRef.current = playbackSpeed;
  }, [playbackSpeed]);
  useEffect(() => {
    audioQualityRef.current = audioQuality;
  }, [audioQuality]);
  useEffect(() => {
    sleepTimerModeRef.current = sleepTimerMode;
  }, [sleepTimerMode]);
  useEffect(() => {
    autoPlayRadioRef.current = autoPlayRadio;
  }, [autoPlayRadio]);
  useEffect(() => {
    playHistoryRef.current = playHistory;
  }, [playHistory]);
  useEffect(() => {
    eqEnabledRef.current = eqEnabled;
  }, [eqEnabled]);
  useEffect(() => {
    eqBandsRef.current = eqBands;
  }, [eqBands]);
  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const fallbackToYoutubeIframe = useCallback(
    async (track: Track, explicitVideoId?: string) => {
      haltAllOtherEnginesExcept('youtube_iframe');
      if (audioRef.current) {
        // audioRef.current.removeAttribute('src');
      }
      activeEngineRef.current = 'youtube_iframe';
      setIsLoadingAudio(true);
      setAudioError(null);

      let vid = explicitVideoId || track.videoId;
      let extraVids = ytFallbackVideoIdsRef.current;

      if (!vid) {
        const ytResolved = await resolvePlayableStream(track, audioQualityRef.current);
        vid = ytResolved.youtubeVideoId;
        extraVids = ytResolved.fallbackVideoIds || [];
      }

      if (!vid) {
        setIsLoadingAudio(false);
        setIsPlaying(false);
        setAudioError('Full official stream unavailable for this track yet');
        return;
      }

      const bridge = getNativeBridge();
      if (bridge) {
        const ytStreams = await resolveFastAndEdgeYouTubeStreams(vid);
        if (ytStreams.length > 0) {
          const allCandidates = buildNativeYtCandidates(ytStreams);
          startNativeTrack(
            bridge,
            { ...track, videoId: vid },
            allCandidates[0],
            allCandidates.slice(1)
          );
          consecutiveSkipCountRef.current = 0;
          recordRecentlyPlayed({ ...track, videoId: vid, needsResolve: false });
          return;
        }
      }

      ytFallbackVideoIdsRef.current = extraVids;
      ytFallbackIdxRef.current = 0;

      try {
        await youtubeIframeController.loadAndPlay(vid, {
          volume: volumeRef.current,
          muted: isMutedRef.current,
          playbackRate: playbackSpeedRef.current,
        });
        backgroundAudioKeepAlive.start();
        consecutiveSkipCountRef.current = 0;
        recordRecentlyPlayed({ ...track, videoId: vid, needsResolve: false });
      } catch {
        setIsLoadingAudio(false);
        setIsPlaying(false);
        setAudioError('Could not start stream for this track');
      }
    },
    [haltAllOtherEnginesExcept, recordRecentlyPlayed, startNativeTrack]
  );

  const getTrackUrlForQuality = useCallback(
    async (track: Track, quality: AudioQuality): Promise<ResolvedStreamResult> => {
      const offlineOrLocal = await resolvePlayableAudioUrl(track);
      if (offlineOrLocal && offlineOrLocal.startsWith('blob:')) {
        return {
          playbackMode: 'audio',
          url: offlineOrLocal,
          fallbackUrls: [],
          qualityLabel: track.qualityLabel || '320kbps',
        };
      }
      if (track.isLocal) {
        return {
          playbackMode: 'audio',
          url: offlineOrLocal,
          fallbackUrls: [],
          qualityLabel: track.qualityLabel || '320kbps',
        };
      }

      const directAudio =
        quality === 'saver'
          ? track.audioUrlSaver || track.audioUrl || track.audioUrlHigh
          : track.audioUrlHigh || track.audioUrl || track.audioUrlSaver;
      const safeDirect = upgradeToHttpsUrl(directAudio || '', true);

      if (safeDirect) {
        const rawFallbacks = (track.fallbackAudioUrls || [])
          .map((u) => upgradeToHttpsUrl(u, true))
          .filter((u): u is string => Boolean(u) && u !== safeDirect);

        const orderedFallbacks: string[] = [];
        for (const u of rawFallbacks) {
          if (!orderedFallbacks.includes(u)) orderedFallbacks.push(u);
        }
        const proxiedDirect = wrapWithEdgeStreamProxy(safeDirect);
        if (proxiedDirect !== safeDirect && !orderedFallbacks.includes(proxiedDirect)) {
          orderedFallbacks.push(proxiedDirect);
        }
        for (const u of rawFallbacks) {
          const proxied = wrapWithEdgeStreamProxy(u);
          if (!orderedFallbacks.includes(proxied)) orderedFallbacks.push(proxied);
        }

        return {
          playbackMode: 'audio',
          url: safeDirect,
          fallbackUrls: orderedFallbacks,
          youtubeVideoId: track.videoId,
          qualityLabel: track.qualityLabel || '320kbps',
          audioUrlHigh: safeDirect,
          audioUrlSaver: safeDirect,
        };
      }

      const hasExplicitYouTubeId =
        track.source === 'youtube' ||
        Boolean(track.videoId && /^[a-zA-Z0-9_-]{11}$/.test(track.videoId));

      if (hasExplicitYouTubeId && track.videoId && /^[a-zA-Z0-9_-]{11}$/.test(track.videoId)) {
        const ytStreams = await resolveFastAndEdgeYouTubeStreams(track.videoId);
        if (ytStreams.length > 0) {
          const mergedYt = buildNativeYtCandidates(ytStreams);
          return {
            playbackMode: 'audio',
            url: mergedYt[0],
            fallbackUrls: mergedYt.slice(1),
            youtubeVideoId: track.videoId,
            qualityLabel: 'HQ Stream',
            audioUrlHigh: mergedYt[0],
            audioUrlSaver: mergedYt[0],
          };
        }
        return {
          playbackMode: 'youtube_iframe',
          url: '',
          fallbackUrls: [],
          youtubeVideoId: track.videoId,
          qualityLabel: 'HQ Stream',
        };
      }

      const resolved = await resolvePlayableStream(track, quality);
      if (resolved.playbackMode === 'audio' && resolved.url && resolved.url.startsWith('http')) {
        const allUrls = [resolved.url, ...(resolved.fallbackUrls || [])].filter(Boolean);
        const directFirst = allUrls.find((u) => !u.includes('/api/stream?proxy=')) || allUrls[0];
        const rest: string[] = [];
        for (const u of allUrls) {
          if (u !== directFirst && !rest.includes(u)) rest.push(u);
        }
        const proxiedFirst = wrapWithEdgeStreamProxy(directFirst);
        if (proxiedFirst !== directFirst && !rest.includes(proxiedFirst)) {
          rest.push(proxiedFirst);
        }
        return {
          ...resolved,
          url: directFirst,
          fallbackUrls: rest,
        };
      }
      return resolved;
    },
    [resolvePlayableAudioUrl]
  );

  const prefetchUpcomingTrack = useCallback(async () => {
    if (getNativeBridge()) return;
    const nextCandidate = userQueueRef.current[0] || upNextRef.current[0];
    if (!nextCandidate || prefetchedTrackIdRef.current === nextCandidate.id) return;
    prefetchedTrackIdRef.current = nextCandidate.id;

    try {
      const resolved = await getTrackUrlForQuality(nextCandidate, audioQualityRef.current);
      if (resolved.playbackMode === 'audio' && resolved.url && prefetchAudioRef.current) {
        prefetchAudioRef.current.src = resolved.url;
        prefetchAudioRef.current.preload = 'metadata';
        prefetchAudioRef.current.load();
      }
    } catch {}
  }, [getTrackUrlForQuality]);

  const populateRelatedQueueInBackground = useCallback(
    async (seedTrack: Track) => {
      if (!autoPlayRadioRef.current) return;
      if (radioSeedIdRef.current === seedTrack.id) return;
      radioSeedIdRef.current = seedTrack.id;
      setIsFetchingRadio(true);
      try {
        const exclude = new Set<string>([
          seedTrack.id,
          ...userQueueRef.current.map((t) => t.id),
          ...upNextRef.current.map((t) => t.id),
          ...playHistoryRef.current.slice(-20).map((t) => t.id),
        ]);
        let related = await fetchRelatedTracks(seedTrack, exclude, 15);
        if (!related || related.length === 0) {
          related = await fetchEdgeFallbackRelatedTracks(seedTrack, exclude, 15);
        }
        if (related.length > 0 && currentTrackRef.current?.id === seedTrack.id) {
          setUpNext((prev) => {
            const existingIds = new Set(prev.map((t) => t.id));
            const uniqueNew = related.filter((t) => !existingIds.has(t.id));
            const merged = [...prev, ...uniqueNew];
            setUnshuffledUpNext(merged);
            return isShuffledRef.current ? fisherYatesShuffle(merged) : merged;
          });
          setOriginalContext((prev) => {
            const existingIds = new Set(prev.map((t) => t.id));
            return [...prev, ...related.filter((t) => !existingIds.has(t.id))];
          });
          void prefetchUpcomingTrack();
        }
      } catch {
      } finally {
        setIsFetchingRadio(false);
      }
    },
    [prefetchUpcomingTrack]
  );

  const triggerEndlessRadio = useCallback(
    async (seedTrack: Track) => {
      setIsFetchingRadio(true);
      try {
        const exclude = new Set<string>([
          seedTrack.id,
          ...playHistoryRef.current.slice(-25).map((t) => t.id),
        ]);
        let related = await fetchRelatedTracks(seedTrack, exclude, 15);
        if (!related || related.length === 0) {
          related = await fetchEdgeFallbackRelatedTracks(seedTrack, exclude, 15);
        }
        if (related.length > 0) {
          const [first, ...rest] = related;
          setPlayHistory((prev) => [...prev.slice(-49), seedTrack]);
          setCurrentTrack(first);
          setPlayNonce((n) => n + 1);
          setUpNext(rest);
          setUnshuffledUpNext(rest);
          setOriginalContext([seedTrack, ...related]);
          showToast(`Related Radio · Playing tracks like ${seedTrack.artists[0]?.name || seedTrack.title}`);
        } else {
          setIsPlaying(false);
        }
      } catch {
        setIsPlaying(false);
      } finally {
        setIsFetchingRadio(false);
      }
    },
    [showToast]
  );

  const advanceToNextTrack = useCallback(
    (fromEndedEvent: boolean) => {
      const audio = audioRef.current;
      const cur = currentTrackRef.current;
      const bridge = getNativeBridge();

      if (fromEndedEvent && sleepTimerModeRef.current === 'end_of_track') {
        userPausedRef.current = true;
        setSleepTimerMode('off');
        setSleepTimerSecondsLeft(null);
        setIsPlaying(false);
        if (bridge && activeEngineRef.current === 'native_android') {
          try {
            bridge.pause();
          } catch {}
        }
        if (audio) audio.pause();
        youtubeIframeController.pause();
        showToast('Sleep timer paused playback at end of track');
        return;
      }

      if (fromEndedEvent && repeatModeRef.current === 'one') {
        if (bridge && activeEngineRef.current === 'native_android') {
          try {
            bridge.seekTo(0);
            bridge.resume();
          } catch {}
          return;
        }
        if (activeEngineRef.current === 'youtube_iframe') {
          youtubeIframeController.seekTo(0);
          youtubeIframeController.setPlaybackRate(playbackSpeedRef.current);
          youtubeIframeController.play();
          return;
        }
        if (audio) {
          audio.currentTime = 0;
          audio.playbackRate = playbackSpeedRef.current;
          void audio.play().catch(() => {});
          return;
        }
      }

      const pinned = userQueueRef.current;
      if (pinned.length > 0) {
        const [nextPinned, ...restPinned] = pinned;
        if (cur) setPlayHistory((prev) => [...prev.slice(-49), cur]);
        setUserQueue(restPinned);
        startPlaybackImmediatelyOnTap(nextPinned);
        setCurrentTrack(nextPinned);
        setPlayNonce((n) => n + 1);
        return;
      }

      const remaining = upNextRef.current;
      if (remaining.length > 0) {
        const [nextAuto, ...restAuto] = remaining;
        if (cur) setPlayHistory((prev) => [...prev.slice(-49), cur]);
        setUpNext(restAuto);
        setUnshuffledUpNext((prev) => prev.filter((t) => t.id !== nextAuto.id));
        startPlaybackImmediatelyOnTap(nextAuto);
        setCurrentTrack(nextAuto);
        setPlayNonce((n) => n + 1);
        if (restAuto.length <= 2 && autoPlayRadioRef.current) {
          void populateRelatedQueueInBackground(nextAuto);
        }
        return;
      }

      const ctx = originalContextRef.current;
      if (repeatModeRef.current === 'all' && ctx.length > 0) {
        const ordered = isShuffledRef.current ? fisherYatesShuffle(ctx) : ctx;
        const [first, ...rest] = ordered;
        if (cur) setPlayHistory((prev) => [...prev.slice(-49), cur]);
        startPlaybackImmediatelyOnTap(first);
        setCurrentTrack(first);
        setPlayNonce((n) => n + 1);
        setUpNext(rest);
        setUnshuffledUpNext(ctx.filter((t) => t.id !== first.id));
        return;
      }

      if (cur && autoPlayRadioRef.current) {
        void triggerEndlessRadio(cur);
        return;
      }

      setIsPlaying(false);
    },
    [populateRelatedQueueInBackground, showToast, startPlaybackImmediatelyOnTap, triggerEndlessRadio]
  );

  useEffect(() => {
    window.__onNativeMediaState = (state, posSec, durSec) => {
      if (activeEngineRef.current !== 'native_android') return;
      if (Number.isFinite(posSec) && posSec >= 0) {
        currentTimeRef.current = posSec;
        setCurrentTime(posSec);
        if (posSec > 0.2) {
          clearNativeStallTimer();
        }
      }
      if (Number.isFinite(durSec) && durSec > 0) {
        durationRef.current = durSec;
        setDuration(durSec);
      }

      if (state === 'playing') {
        clearNativeStallTimer();
        haltAllOtherEnginesExcept('native_android');
        userPausedRef.current = false;
        consecutiveSkipCountRef.current = 0;
        setIsPlaying(true);
        setIsLoadingAudio(false);
        setAudioError(null);
      } else if (state === 'paused') {
        setIsPlaying(false);
        setIsLoadingAudio(false);
      } else if (state === 'buffering') {
        setIsLoadingAudio(true);
      } else if (state === 'ended') {
        clearNativeStallTimer();
        advanceToNextTrack(true);
      } else if (state === 'error') {
        clearNativeStallTimer();
        const backups = fallbackUrlsRef.current;
        const bridge = getNativeBridge();
        const cur = currentTrackRef.current;
        if (bridge && cur && fallbackIdxRef.current < backups.length) {
          const nextUrl = backups[fallbackIdxRef.current];
          fallbackIdxRef.current += 1;
          if (nextUrl) {
            setIsLoadingAudio(true);
            bridge.playStream(
              nextUrl,
              cur.title,
              cur.artistText,
              cur.localizedSubtitle || cur.album || 'SonicWave',
              upgradeToHttpsUrl(cur.image, true) || '',
              cur.duration || 0
            );
            return;
          }
        }
        if (cur) {
          void fallbackToYoutubeIframe(cur, ytFallbackVideoIdsRef.current[0]);
        } else {
          setIsLoadingAudio(false);
          setIsPlaying(false);
          setAudioError('Full official stream unavailable for this track yet');
        }
      }
    };

    window.__onNativeMediaAction = (action) => {
      const bridge = getNativeBridge();
      const cur = currentTrackRef.current;
      if (action === 'play') {
        if (!cur) return;
        userPausedRef.current = false;
        if (bridge && activeEngineRef.current === 'native_android') {
          haltAllOtherEnginesExcept('native_android');
          bridge.resume();
          setIsPlaying(true);
        } else if (bridge) {
          const raw =
            audioQualityRef.current === 'saver'
              ? cur.audioUrlSaver || cur.audioUrl || cur.audioUrlHigh
              : cur.audioUrlHigh || cur.audioUrl || cur.audioUrlSaver;
          const safe = upgradeToHttpsUrl(raw || '', true);
          if (safe && safe.startsWith('http')) {
            startNativeTrack(bridge, cur, toNativeStreamUrl(safe), []);
            setIsPlaying(true);
          } else {
            haltAllOtherEnginesExcept('youtube_iframe');
            youtubeIframeController.play();
            setIsPlaying(true);
          }
        } else if (activeEngineRef.current === 'youtube_iframe') {
          haltAllOtherEnginesExcept('youtube_iframe');
          youtubeIframeController.play();
          setIsPlaying(true);
        } else if (audioRef.current) {
          haltAllOtherEnginesExcept('audio');
          void audioRef.current.play().catch(() => {});
        }
      } else if (action === 'pause') {
        userPausedRef.current = true;
        if (bridge && activeEngineRef.current === 'native_android') {
          bridge.pause();
          setIsPlaying(false);
        } else if (activeEngineRef.current === 'youtube_iframe') {
          youtubeIframeController.pause();
          backgroundAudioKeepAlive.stop();
          setIsPlaying(false);
        } else if (audioRef.current) {
          audioRef.current.pause();
          setIsPlaying(false);
        }
      } else if (action === 'next') {
        advanceToNextTrack(false);
      } else if (action === 'previous') {
        const activeTime = currentTimeRef.current;
        if (activeTime > 3) {
          if (bridge && activeEngineRef.current === 'native_android') {
            bridge.seekTo(0);
          } else if (audioRef.current) {
            audioRef.current.currentTime = 0;
          }
          setCurrentTime(0);
          return;
        }
        const hist = playHistoryRef.current;
        if (hist.length > 0) {
          const prevTrack = hist[hist.length - 1];
          setPlayHistory((prev) => prev.slice(0, -1));
          if (currentTrackRef.current) {
            const c = currentTrackRef.current;
            setUpNext((prev) => [c, ...prev]);
            setUnshuffledUpNext((prev) => [c, ...prev]);
          }
          startPlaybackImmediatelyOnTap(prevTrack);
          setCurrentTrack(prevTrack);
          setPlayNonce((n) => n + 1);
        } else if (bridge && activeEngineRef.current === 'native_android') {
          bridge.seekTo(0);
          setCurrentTime(0);
        }
      }
    };

    return () => {
      delete window.__onNativeMediaState;
      delete window.__onNativeMediaAction;
    };
  }, [
    advanceToNextTrack,
    clearNativeStallTimer,
    fallbackToYoutubeIframe,
    haltAllOtherEnginesExcept,
    startNativeTrack,
    startPlaybackImmediatelyOnTap,
  ]);

  useEffect(() => {
    let audio = document.getElementById('sonicwave-native-audio') as HTMLAudioElement | null;
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = 'sonicwave-native-audio';
      audio.preload = 'auto';
      audio.setAttribute('playsinline', 'true');
      audio.setAttribute('webkit-playsinline', 'true');
      audio.style.display = 'none';
      if (document.body) {
        document.body.appendChild(audio);
      }
    }
    audio.volume = isMutedRef.current ? 0 : Math.min(1, Math.max(0, volumeRef.current));
    audioRef.current = audio;

    const prefetcher = new Audio();
    prefetcher.preload = 'metadata';
    prefetcher.muted = true;
    prefetchAudioRef.current = prefetcher;

    const handleTimeUpdate = () => {
      const t = audio.currentTime || 0;
      if (t > 0.1) {
        clearAudioStallTimer();
      }
      currentTimeRef.current = t;
      if (typeof document === 'undefined' || !document.hidden) {
        setCurrentTime(t);
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        syncMediaSessionPosition(t, audio.duration);
        if (t > 4) {
          void prefetchUpcomingTrack();
        }
      }
    };
    const handleDurationChange = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        durationRef.current = audio.duration;
        setDuration(audio.duration);
        syncMediaSessionPosition(audio.currentTime || 0, audio.duration, true);
      }
    };
    const handlePlay = () => {
      haltAllOtherEnginesExcept('audio');
      userPausedRef.current = false;
      clearAudioStallTimer();
      consecutiveSkipCountRef.current = 0;
      audio.muted = isMutedRef.current;
      audio.volume = isMutedRef.current ? 0 : Math.min(1, Math.max(0, volumeRef.current));
      setIsPlaying(true);
      setIsLoadingAudio(false);
      setAudioError(null);
      audio.playbackRate = playbackSpeedRef.current;
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = 'playing';
        } catch {}
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        syncMediaSessionPosition(audio.currentTime || 0, audio.duration, true);
      }
    };
    const handleSeeked = () => {
      audio.muted = isMutedRef.current;
      audio.volume = isMutedRef.current ? 0 : Math.min(1, Math.max(0, volumeRef.current));
    };
    const handlePause = () => {
      setIsPlaying(false);
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = 'paused';
        } catch {}
      }
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        syncMediaSessionPosition(audio.currentTime || 0, audio.duration, true);
      }
    };
    const handleWaiting = () => setIsLoadingAudio(true);
    const handleCanPlay = () => {
      clearAudioStallTimer();
      setIsLoadingAudio(false);
    };
    const handleError = () => {
      if (activeEngineRef.current !== 'audio') return;
      clearAudioStallTimer();

      const backups = fallbackUrlsRef.current;
      if (fallbackIdxRef.current < backups.length) {
        const nextUrl = backups[fallbackIdxRef.current];
        fallbackIdxRef.current += 1;
        if (nextUrl && nextUrl !== audio.src) {
          setIsLoadingAudio(true);
          audio.src = nextUrl;
          audio.playbackRate = playbackSpeedRef.current;
          void audio.play().catch(() => {});
          return;
        }
      }

      if (currentTrackRef.current) {
        void fallbackToYoutubeIframe(currentTrackRef.current, ytFallbackVideoIdsRef.current[0]);
        return;
      }

      setIsLoadingAudio(false);
      setIsPlaying(false);
      setAudioError('Full official stream unavailable for this track yet');
    };
    const handleEnded = () => {
      if (activeEngineRef.current !== 'audio') return;
      advanceToNextTrack(true);
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('durationchange', handleDurationChange);
    audio.addEventListener('loadedmetadata', handleDurationChange);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('seeked', handleSeeked);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('waiting', handleWaiting);
    audio.addEventListener('canplay', handleCanPlay);
    audio.addEventListener('error', handleError);
    audio.addEventListener('ended', handleEnded);

    return () => {
      clearAudioStallTimer();
      // audio.src = '';
       if (prefetchAudioRef.current) {
        prefetchAudioRef.current.src = '';
      }
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('durationchange', handleDurationChange);
      audio.removeEventListener('loadedmetadata', handleDurationChange);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('seeked', handleSeeked);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('waiting', handleWaiting);
      audio.removeEventListener('canplay', handleCanPlay);
      audio.removeEventListener('error', handleError);
      audio.removeEventListener('ended', handleEnded);
    };
  }, [
    advanceToNextTrack,
    clearAudioStallTimer,
    fallbackToYoutubeIframe,
    haltAllOtherEnginesExcept,
    prefetchUpcomingTrack,
    syncMediaSessionPosition,
  ]);

  useEffect(() => {
    youtubeIframeController.setCallbacks({
      onTimeUpdate: (time, dur) => {
        if (activeEngineRef.current !== 'youtube_iframe') return;
        currentTimeRef.current = time;
        setCurrentTime(time);
        if (dur > 0) {
          durationRef.current = dur;
          setDuration(dur);
          syncMediaSessionPosition(time, dur);
        }
      },
      onStatusChange: (status) => {
        if (activeEngineRef.current !== 'youtube_iframe') return;
        if (status === 'playing') {
          haltAllOtherEnginesExcept('youtube_iframe');
          userPausedRef.current = false;
          consecutiveSkipCountRef.current = 0;
          setIsPlaying(true);
          setIsLoadingAudio(false);
          setAudioError(null);
          backgroundAudioKeepAlive.start();
          syncMediaSessionPosition(
            youtubeIframeController.getCurrentTime(),
            youtubeIframeController.getDuration() || durationRef.current,
            true
          );
        } else if (status === 'paused') {
          if (!userPausedRef.current && typeof document !== 'undefined' && document.hidden) {
            youtubeIframeController.ensurePlayingIfActive();
            return;
          }
          setIsPlaying(false);
          setIsLoadingAudio(false);
          backgroundAudioKeepAlive.stop();
          syncMediaSessionPosition(
            youtubeIframeController.getCurrentTime(),
            youtubeIframeController.getDuration() || durationRef.current,
            true
          );
        } else if (status === 'buffering') {
          setIsLoadingAudio(true);
        } else if (status === 'ended') {
          backgroundAudioKeepAlive.stop();
          advanceToNextTrack(true);
        }
      },
      onError: () => {
        if (activeEngineRef.current !== 'youtube_iframe') return;
        const ytBackups = ytFallbackVideoIdsRef.current;
        if (ytFallbackIdxRef.current < ytBackups.length) {
          const nextVid = ytBackups[ytFallbackIdxRef.current];
          ytFallbackIdxRef.current += 1;
          if (nextVid) {
            setIsLoadingAudio(true);
            void youtubeIframeController
              .loadAndPlay(nextVid, {
                volume: volumeRef.current,
                muted: isMutedRef.current,
                playbackRate: playbackSpeedRef.current,
              })
              .catch(() => {
                setIsLoadingAudio(false);
                setIsPlaying(false);
              });
            return;
          }
        }
        setIsLoadingAudio(false);
        setIsPlaying(false);
        setAudioError('Full official stream unavailable for this track yet');
      },
    });
  }, [advanceToNextTrack, haltAllOtherEnginesExcept, syncMediaSessionPosition]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!currentTrack) return;
     addRecentlyPlayed(currentTrack);


    let cancelled = false;
    let skipTimer: number | null = null;
    const alreadyStartedOnTap = syncStartedTrackIdRef.current === currentTrack.id;
    syncStartedTrackIdRef.current = null;

    userPausedRef.current = false;
    clearAudioStallTimer();
    setIsLoadingAudio(!alreadyStartedOnTap || Boolean(audio?.paused));
    setAudioError(null);
    currentTimeRef.current = 0;
    durationRef.current = currentTrack.duration || 0;
    setCurrentTime(0);
    setDuration(currentTrack.duration || 0);

    if (!alreadyStartedOnTap && audio) {
      audio.pause();
    }

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: currentTrack.title,
          artist: currentTrack.artistText,
          album: currentTrack.localizedSubtitle || currentTrack.album || 'SonicWave',
          artwork: buildMediaSessionArtwork(currentTrack.image),
        });
        navigator.mediaSession.playbackState = 'playing';
        syncMediaSessionPosition(0, currentTrack.duration || 0, true);
      } catch {}
    }

    if (alreadyStartedOnTap) {
      recordRecentlyPlayed(currentTrack);
      if (activeEngineRef.current === 'audio' && audio && !currentTrack.isLocal) {
        audioStallTimerRef.current = window.setTimeout(() => {
          if (
            !cancelled &&
            activeEngineRef.current === 'audio' &&
            (audio.currentTime || 0) < 0.2
          ) {
            const backups = fallbackUrlsRef.current;
            if (fallbackIdxRef.current < backups.length) {
              const nextUrl = backups[fallbackIdxRef.current];
              fallbackIdxRef.current += 1;
              if (nextUrl && nextUrl !== audio.src) {
                audio.src = nextUrl;
                audio.playbackRate = playbackSpeedRef.current;
                void audio.play().catch(() => {});
                return;
              }
            }
            void fallbackToYoutubeIframe(currentTrack, currentTrack.videoId);
          }
        }, 2500);
      }
      return () => {
        cancelled = true;
        clearAudioStallTimer();
      };
    }

    (async () => {
      const nativeBridge = getNativeBridge();

      if (nativeBridge && currentTrack.videoId && !currentTrack.audioUrl && !currentTrack.isLocal) {
        const ytStreams = await resolveFastAndEdgeYouTubeStreams(currentTrack.videoId);
        if (cancelled) return;
        if (ytStreams.length > 0) {
          const allCandidates = buildNativeYtCandidates(ytStreams);
          const hydratedTrack: Track = {
            ...currentTrack,
            audioUrl: allCandidates[0],
            audioUrlHigh: allCandidates[0],
            audioUrlSaver: allCandidates[0],
            fallbackAudioUrls: allCandidates.slice(1),
            qualityLabel: 'HQ Stream',
            needsResolve: false,
          };
          setCurrentTrack((prev) => (prev && prev.id === hydratedTrack.id ? hydratedTrack : prev));
          startNativeTrack(nativeBridge, hydratedTrack, allCandidates[0], allCandidates.slice(1));
          recordRecentlyPlayed(hydratedTrack);
          return;
        }
      }
const existingRaw =
  audioQualityRef.current === 'saver'
    ? currentTrack.audioUrlSaver || currentTrack.audioUrl
    : currentTrack.audioUrlHigh || currentTrack.audioUrl;
const existingUrl = existingRaw ? upgradeToHttpsUrl(existingRaw, true) : '';

if (!nativeBridge && !currentTrack.isLocal && existingUrl) {
  const audio = audioRef.current;
  if (audio) {
    haltAllOtherEnginesExcept('audio');
    activeEngineRef.current = 'audio';
    audio.muted = isMutedRef.current;
    audio.volume = isMutedRef.current ? 0 : Math.min(1, Math.max(0, volumeRef.current));
    if (audio.src !== existingUrl) {
      audio.src = existingUrl;
    }
    audio.playbackRate = playbackSpeedRef.current;
    setIsLoadingAudio(false);
    void audio.play().catch(() => {});
    recordRecentlyPlayed(currentTrack);
    return;
  }
}
      const resolved = await getTrackUrlForQuality(currentTrack, audioQualityRef.current);
      if (cancelled) return;

      if (nativeBridge && !resolved.url && resolved.youtubeVideoId) {
        const ytStreams = await resolveFastAndEdgeYouTubeStreams(resolved.youtubeVideoId);
        if (cancelled) return;
        if (ytStreams.length > 0) {
          const mergedYt = buildNativeYtCandidates(ytStreams);
          resolved.playbackMode = 'audio';
          resolved.url = mergedYt[0];
          resolved.fallbackUrls = mergedYt.slice(1);
        }
      }

      const useYoutubeIframe =
        !nativeBridge &&
        (resolved.playbackMode === 'youtube_iframe' || (!resolved.url && Boolean(resolved.youtubeVideoId)));

      if (useYoutubeIframe && resolved.youtubeVideoId) {
        haltAllOtherEnginesExcept('youtube_iframe');
        activeEngineRef.current = 'youtube_iframe';
        fallbackUrlsRef.current = [];
        fallbackIdxRef.current = 0;
        ytFallbackVideoIdsRef.current = resolved.fallbackVideoIds || [];
        ytFallbackIdxRef.current = 0;

        const hydratedTrack: Track =
          currentTrack.needsResolve || !currentTrack.videoId
            ? {
                ...currentTrack,
                videoId: resolved.youtubeVideoId,
                qualityLabel: 'HQ Stream',
                needsResolve: false,
              }
            : currentTrack;

        if (hydratedTrack !== currentTrack) {
          setCurrentTrack((prev) => (prev && prev.id === hydratedTrack.id ? hydratedTrack : prev));
        }

        try {
          await youtubeIframeController.loadAndPlay(resolved.youtubeVideoId, {
            volume: volumeRef.current,
            muted: isMutedRef.current,
            playbackRate: playbackSpeedRef.current,
          });
          if (!cancelled) {
            backgroundAudioKeepAlive.start();
            consecutiveSkipCountRef.current = 0;
            recordRecentlyPlayed(hydratedTrack);
          }
        } catch {
          if (!cancelled) {
            setIsLoadingAudio(false);
            setIsPlaying(false);
            setAudioError('Could not start full YouTube audio player');
          }
        }
        return;
      }

      const src = resolved.url;
      if (!src) {
        if (nativeBridge && resolved.youtubeVideoId) {
          await fallbackToYoutubeIframe(currentTrack, resolved.youtubeVideoId);
          return;
        }
        const message =
          resolved.unavailableReason || 'Full official stream unavailable for this track yet';
        setIsLoadingAudio(false);
        setIsPlaying(false);
        setAudioError(message);
        showToast(message);

        const hasUpcoming =
          userQueueRef.current.length > 0 || upNextRef.current.length > 0;
        if (hasUpcoming && consecutiveSkipCountRef.current < 3) {
          consecutiveSkipCountRef.current += 1;
          skipTimer = window.setTimeout(() => {
            if (!cancelled) {
              advanceToNextTrack(false);
            }
          }, 420);
        } else {
          consecutiveSkipCountRef.current = 0;
        }
        return;
      }

      const primaryNativeUrl = toNativeStreamUrl(src);
      const nativeFallbacks: string[] = [];
      for (const u of resolved.fallbackUrls || []) {
        const clean = upgradeToHttpsUrl(u, true);
        if (clean && clean !== primaryNativeUrl && !nativeFallbacks.includes(clean)) {
          nativeFallbacks.push(clean);
        }
      }
      const proxiedSrc =
        !currentTrack.isLocal && src.startsWith('http') ? wrapWithEdgeStreamProxy(src) : src;
      if (proxiedSrc !== primaryNativeUrl && !nativeFallbacks.includes(proxiedSrc)) {
        nativeFallbacks.push(proxiedSrc);
      }

      fallbackUrlsRef.current = nativeFallbacks;
      fallbackIdxRef.current = 0;
      ytFallbackVideoIdsRef.current = [
        ...(resolved.youtubeVideoId ? [resolved.youtubeVideoId] : []),
        ...(resolved.fallbackVideoIds || []),
      ];
      ytFallbackIdxRef.current = 0;

      const hydratedTrack: Track =
        currentTrack.needsResolve || !currentTrack.audioUrl
          ? {
              ...currentTrack,
              audioUrl: resolved.audioUrlHigh || src,
              audioUrlHigh: resolved.audioUrlHigh || src,
              audioUrlSaver: resolved.audioUrlSaver || src,
              fallbackAudioUrls: resolved.fallbackUrls,
              videoId: resolved.youtubeVideoId || currentTrack.videoId,
              qualityLabel: resolved.qualityLabel || currentTrack.qualityLabel || '320kbps',
              needsResolve: false,
            }
          : currentTrack;

      if (hydratedTrack !== currentTrack) {
        setCurrentTrack((prev) => (prev && prev.id === hydratedTrack.id ? hydratedTrack : prev));
      }

      if (nativeBridge && primaryNativeUrl.startsWith('http')) {
        startNativeTrack(nativeBridge, hydratedTrack, primaryNativeUrl, nativeFallbacks);
        recordRecentlyPlayed(hydratedTrack);
        return;
      }

      if (!audio) return;
      haltAllOtherEnginesExcept('audio');
      activeEngineRef.current = 'audio';
      const webQueue = [src, ...nativeFallbacks, proxiedSrc].filter(
        (u, i, arr) => Boolean(u) && arr.indexOf(u) === i
      );
      fallbackUrlsRef.current = webQueue.slice(1);
      fallbackIdxRef.current = 0;

      audio.muted = isMutedRef.current;
      audio.volume = isMutedRef.current ? 0 : Math.min(1, Math.max(0, volumeRef.current));
      const directUrl = upgradeToHttpsUrl(src, true);
if (audio.src !== directUrl) {
  audio.src = directUrl;
}
audio.playbackRate = playbackSpeedRef.current;
setIsLoadingAudio(false);

/*
      if (!currentTrack.isLocal) {
        audioStallTimerRef.current = window.setTimeout(() => {
          if (
            !cancelled &&
            activeEngineRef.current === 'audio' &&
            (audio.currentTime || 0) < 0.2
          ) {
            const backups = fallbackUrlsRef.current;
            if (fallbackIdxRef.current < backups.length) {
              const nextUrl = backups[fallbackIdxRef.current];
              fallbackIdxRef.current += 1;
              if (nextUrl && nextUrl !== audio.src) {
                audio.src = nextUrl;
                audio.playbackRate = playbackSpeedRef.current;
                void audio.play().catch(() => {});
                return;
              }
            }
            void fallbackToYoutubeIframe(hydratedTrack, resolved.youtubeVideoId);
          }
        }, 2500);
      }
*/
      try {
        await audio.play();
        consecutiveSkipCountRef.current = 0;
        recordRecentlyPlayed(hydratedTrack);
      } catch {
        clearAudioStallTimer();
        if (!cancelled && fallbackIdxRef.current < fallbackUrlsRef.current.length) {
          const nextUrl = fallbackUrlsRef.current[fallbackIdxRef.current];
          fallbackIdxRef.current += 1;
          if (nextUrl) {
            audio.src = nextUrl;
            try {
              await audio.play();
              recordRecentlyPlayed(hydratedTrack);
              return;
            } catch {}
          }
        }
        if (!cancelled && !currentTrack.isLocal) {
          void fallbackToYoutubeIframe(hydratedTrack, resolved.youtubeVideoId);
        } else {
          setIsLoadingAudio(false);
          setIsPlaying(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      clearAudioStallTimer();
      if (skipTimer !== null) {
        window.clearTimeout(skipTimer);
      }
    };
  }, [currentTrack?.id, playNonce, haltAllOtherEnginesExcept, showToast, startNativeTrack]);

  useEffect(() => {
    const effectiveVol = isMuted ? 0 : Math.min(1, Math.max(0, volume));
    if (audioRef.current) {
      audioRef.current.muted = isMuted;
      audioRef.current.volume = effectiveVol;
    }
    const bridge = getNativeBridge();
    if (bridge) {
      try {
        bridge.setVolume(effectiveVol);
      } catch {}
    }
    youtubeIframeController.setVolume(volume, isMuted);
  }, [volume, isMuted]);

  useEffect(() => {
    if (sleepTimerMode === 'off' || sleepTimerMode === 'end_of_track') {
      return;
    }

    const interval = window.setInterval(() => {
      setSleepTimerSecondsLeft((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          userPausedRef.current = true;
          const bridge = getNativeBridge();
          if (bridge && activeEngineRef.current === 'native_android') {
            try {
              bridge.pause();
            } catch {}
          }
          if (audioRef.current) {
            audioRef.current.pause();
          }
          youtubeIframeController.pause();
          setIsPlaying(false);
          setSleepTimerMode('off');
          showToast('Sleep timer expired · Playback paused');
          return null;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [sleepTimerMode, showToast]);

  const playTrack = useCallback(
    (track: Track, list?: Track[]) => {
      if (currentTrackRef.current?.id === track.id) {
        const bridge = getNativeBridge();
        if (bridge && activeEngineRef.current === 'native_android') {
          if (isPlayingRef.current) {
            userPausedRef.current = true;
            bridge.pause();
          } else {
            haltAllOtherEnginesExcept('native_android');
            userPausedRef.current = false;
            bridge.resume();
          }
          return;
        }
        if (activeEngineRef.current === 'youtube_iframe') {
          if (isPlayingRef.current) {
            userPausedRef.current = true;
            youtubeIframeController.pause();
            setIsPlaying(false);
          } else {
            haltAllOtherEnginesExcept('youtube_iframe');
            userPausedRef.current = false;
            youtubeIframeController.play();
            setIsPlaying(true);
          }
          return;
        }
        if (audioRef.current?.src) {
          if (audioRef.current.paused) {
            haltAllOtherEnginesExcept('audio');
            userPausedRef.current = false;
            void audioRef.current.play().catch(() => {});
          } else {
            userPausedRef.current = true;
            audioRef.current.pause();
          }
          return;
        }
      }

      const sourceList = (list && list.length > 0 ? list : [track]).filter((t) =>
        isTrackPlayable(t)
      );
      const idx = sourceList.findIndex((t) => t.id === track.id);
      const afterTracks =
        idx >= 0 ? sourceList.slice(idx + 1) : sourceList.filter((t) => t.id !== track.id);

      if (currentTrackRef.current) {
        setPlayHistory((prev) => [...prev.slice(-49), currentTrackRef.current!]);
      }

      radioSeedIdRef.current = null;
      setOriginalContext(sourceList);
      (window as any).__psTrackDur = Number(track.duration || 0);
      startPlaybackImmediatelyOnTap(track);
      setCurrentTrack(track);
      setPlayNonce((n) => n + 1);
      setUnshuffledUpNext(afterTracks);
      setUpNext(isShuffledRef.current ? fisherYatesShuffle(afterTracks) : afterTracks);

      if (afterTracks.length === 0 && autoPlayRadioRef.current) {
        void populateRelatedQueueInBackground(track);
      }
    },
    [haltAllOtherEnginesExcept, populateRelatedQueueInBackground, startPlaybackImmediatelyOnTap]
  );

  const playTrackList = useCallback(
    (tracks: Track[], startIndex = 0, shuffleStart = false) => {
      const playable = tracks.filter((t) => isTrackPlayable(t));
      if (playable.length === 0) return;

      if (currentTrackRef.current) {
        setPlayHistory((prev) => [...prev.slice(-49), currentTrackRef.current!]);
      }

      radioSeedIdRef.current = null;
      setOriginalContext(playable);

      if (shuffleStart) {
        setIsShuffled(true);
        const shuffled = fisherYatesShuffle(playable);
        const [first, ...rest] = shuffled;
        startPlaybackImmediatelyOnTap(first);
        setCurrentTrack(first);
        setPlayNonce((n) => n + 1);
        setUpNext(rest);
        setUnshuffledUpNext(playable.filter((t) => t.id !== first.id));
      } else {
        const safeIndex = Math.min(Math.max(startIndex, 0), playable.length - 1);
        const first = playable[safeIndex];
        const rest = playable.slice(safeIndex + 1);
        startPlaybackImmediatelyOnTap(first);
        setCurrentTrack(first);
        setPlayNonce((n) => n + 1);
        setUnshuffledUpNext(rest);
        setUpNext(isShuffledRef.current ? fisherYatesShuffle(rest) : rest);
      }
    },
    [startPlaybackImmediatelyOnTap]
  );

  const togglePlayPause = useCallback(() => {
    if (!currentTrackRef.current) return;
    const bridge = getNativeBridge();
    if (bridge && activeEngineRef.current === 'native_android') {
      if (isPlayingRef.current) {
        userPausedRef.current = true;
        bridge.pause();
      } else {
        haltAllOtherEnginesExcept('native_android');
        userPausedRef.current = false;
        bridge.resume();
      }
      return;
    }
    if (activeEngineRef.current === 'youtube_iframe') {
      if (isPlayingRef.current) {
        userPausedRef.current = true;
        youtubeIframeController.pause();
        backgroundAudioKeepAlive.stop();
        setIsPlaying(false);
      } else {
        haltAllOtherEnginesExcept('youtube_iframe');
        userPausedRef.current = false;
        youtubeIframeController.play();
        setIsPlaying(true);
      }
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      haltAllOtherEnginesExcept('audio');
      userPausedRef.current = false;
      void audio.play().catch(() => {
        setPlayNonce((n) => n + 1);
      });
    } else {
      userPausedRef.current = true;
      audio.pause();
    }
  }, [haltAllOtherEnginesExcept]);

  const playNext = useCallback(() => {
    advanceToNextTrack(false);
  }, [advanceToNextTrack]);

  const playPrevious = useCallback(() => {
    const bridge = getNativeBridge();
    const activeTime =
      activeEngineRef.current === 'native_android'
        ? currentTimeRef.current
        : activeEngineRef.current === 'youtube_iframe'
        ? youtubeIframeController.getCurrentTime()
        : audioRef.current?.currentTime || 0;

    if (activeTime > 3) {
      if (bridge && activeEngineRef.current === 'native_android') {
        bridge.seekTo(0);
      } else if (activeEngineRef.current === 'youtube_iframe') {
        youtubeIframeController.seekTo(0);
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
      }
      setCurrentTime(0);
      return;
    }

    const hist = playHistoryRef.current;
    if (hist.length > 0) {
      const prevTrack = hist[hist.length - 1];
      setPlayHistory((prev) => prev.slice(0, -1));
      if (currentTrackRef.current) {
        const cur = currentTrackRef.current;
        setUpNext((prev) => [cur, ...prev]);
        setUnshuffledUpNext((prev) => [cur, ...prev]);
      }
      startPlaybackImmediatelyOnTap(prevTrack);
      setCurrentTrack(prevTrack);
      setPlayNonce((n) => n + 1);
      return;
    }

    if (bridge && activeEngineRef.current === 'native_android') {
      bridge.seekTo(0);
    } else if (activeEngineRef.current === 'youtube_iframe') {
      youtubeIframeController.seekTo(0);
    } else if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
    setCurrentTime(0);
  }, [startPlaybackImmediatelyOnTap]);

  const seekTo = useCallback(
    (time: number) => {
      if (!Number.isFinite(time)) return;
      const clamped = Math.max(0, time);
      currentTimeRef.current = clamped;
      const bridge = getNativeBridge();
      if (bridge && activeEngineRef.current === 'native_android') {
        bridge.seekTo(clamped);
        setCurrentTime(clamped);
        return;
      }
      if (activeEngineRef.current === 'youtube_iframe') {
        youtubeIframeController.seekTo(clamped);
        setCurrentTime(clamped);
        syncMediaSessionPosition(
          clamped,
          youtubeIframeController.getDuration() || durationRef.current,
          true
        );
        return;
      }
      const audio = audioRef.current;
      if (!audio) return;
      audio.currentTime = clamped;
      setCurrentTime(clamped);
      syncMediaSessionPosition(clamped, audio.duration || durationRef.current, true);
    },
    [syncMediaSessionPosition]
  );

  const setVolume = useCallback((vol: number) => {
    const clamped = Math.min(1, Math.max(0, vol));
    setVolumeState(clamped);
    if (clamped > 0) setIsMuted(false);
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const toggleShuffle = useCallback(() => {
    const nextShuffle = !isShuffledRef.current;
    setIsShuffled(nextShuffle);
    const currentRemaining = upNextRef.current;

    if (nextShuffle) {
      unshuffledUpNextRef.current = currentRemaining;
      setUnshuffledUpNext(currentRemaining);
      setUpNext(fisherYatesShuffle(currentRemaining));
      showToast('Shuffle on · Upcoming tracks shuffled');
    } else {
      const remainingIds = new Set(currentRemaining.map((t) => t.id));
      const restored = unshuffledUpNextRef.current.filter((t) => remainingIds.has(t.id));
      const restoredIds = new Set(restored.map((t) => t.id));
      const missing = currentRemaining.filter((t) => !restoredIds.has(t.id));
      setUpNext([...restored, ...missing]);
      showToast('Shuffle off');
    }
  }, [showToast]);

  const cycleRepeatMode = useCallback(() => {
    setRepeatMode((prev) => {
      const next = prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off';
      showToast(
        next === 'all' ? 'Repeat all' : next === 'one' ? 'Repeat one track' : 'Repeat off'
      );
      return next;
    });
  }, [showToast]);

  const playNextTrack = useCallback(
    (track: Track) => {
      if (!currentTrackRef.current) {
        playTrack(track, [track]);
        return;
      }
      setUserQueue((prev) => [track, ...prev]);
      showToast(`Playing next: ${track.title}`);
    },
    [playTrack, showToast]
  );

  const addToQueue = useCallback(
    (track: Track) => {
      if (!currentTrackRef.current) {
        playTrack(track, [track]);
        return;
      }
      setUserQueue((prev) => [...prev, track]);
      showToast('Added to queue');
    },
    [playTrack, showToast]
  );

  const moveUserQueueTrack = useCallback((index: number, direction: 'up' | 'down') => {
    setUserQueue((prev) => {
      const target = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || target < 0 || index >= prev.length || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  }, []);

  const moveUpNextTrack = useCallback((index: number, direction: 'up' | 'down') => {
    setUpNext((prev) => {
      const target = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || target < 0 || index >= prev.length || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  }, []);

  const reorderUserQueue = useCallback((fromIndex: number, toIndex: number) => {
    setUserQueue((prev) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const copy = [...prev];
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      return copy;
    });
  }, []);

  const reorderUpNext = useCallback((fromIndex: number, toIndex: number) => {
    setUpNext((prev) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length
      ) {
        return prev;
      }
      const copy = [...prev];
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      return copy;
    });
  }, []);

  const removeFromUserQueue = useCallback((index: number) => {
    setUserQueue((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const removeFromUpNext = useCallback((index: number) => {
    setUpNext((prev) => {
      const removed = prev[index];
      if (removed) {
        setUnshuffledUpNext((unshuf) => unshuf.filter((t) => t.id !== removed.id));
      }
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  const clearUserQueue = useCallback(() => {
    setUserQueue([]);
    showToast('Cleared Next in Queue');
  }, [showToast]);

  const jumpToUserQueueIndex = useCallback(
    (index: number) => {
      const pinned = userQueueRef.current;
      if (index < 0 || index >= pinned.length) return;
      const chosen = pinned[index];
      const remainingPinned = pinned.slice(index + 1);
      if (currentTrackRef.current) {
        setPlayHistory((prev) => [...prev.slice(-49), currentTrackRef.current!]);
      }
      setUserQueue(remainingPinned);
      startPlaybackImmediatelyOnTap(chosen);
      setCurrentTrack(chosen);
      setPlayNonce((n) => n + 1);
    },
    [startPlaybackImmediatelyOnTap]
  );

  const jumpToUpNextIndex = useCallback(
    (index: number) => {
      const list = upNextRef.current;
      if (index < 0 || index >= list.length) return;
      const chosen = list[index];
      const rest = list.slice(index + 1);
      if (currentTrackRef.current) {
        setPlayHistory((prev) => [...prev.slice(-49), currentTrackRef.current!]);
      }
      setUpNext(rest);
      setUnshuffledUpNext((prev) => prev.filter((t) => rest.some((r) => r.id === t.id)));
      startPlaybackImmediatelyOnTap(chosen);
      setCurrentTrack(chosen);
      setPlayNonce((n) => n + 1);
    },
    [startPlaybackImmediatelyOnTap]
  );

  const setPlaybackSpeed = useCallback(
    (speed: PlaybackSpeed) => {
      setPlaybackSpeedState(speed);
      playbackSpeedRef.current = speed;
      const bridge = getNativeBridge();
      if (bridge) {
        try {
          bridge.setPlaybackSpeed(speed);
        } catch {}
      }
      if (audioRef.current) {
        audioRef.current.playbackRate = speed;
      }
      youtubeIframeController.setPlaybackRate(speed);
      syncMediaSessionPosition(currentTimeRef.current, durationRef.current, true);
      showToast(`Playback speed: ${speed}x`);
    },
    [showToast, syncMediaSessionPosition]
  );

  const stopPlayback = useCallback(() => {
    userPausedRef.current = true;
    clearAudioStallTimer();
    clearNativeStallTimer();
    const bridge = getNativeBridge();
    if (bridge) {
      try {
        bridge.stop();
      } catch {}
    }
    if (audioRef.current) {
      audioRef.current.pause();
      // audioRef.current.removeAttribute('src');
    }
    youtubeIframeController.stop();
    backgroundAudioKeepAlive.stop();
    activeEngineRef.current = 'audio';
    currentTimeRef.current = 0;
    durationRef.current = 0;
    setIsPlaying(false);
    setIsLoadingAudio(false);
    setCurrentTrack(null);
    setUserQueue([]);
    setUpNext([]);
    setCurrentTime(0);
    setDuration(0);
    isNowPlayingOpenRef.current = false;
    isQueueDrawerOpenRef.current = false;
    setIsNowPlayingOpenState(false);
    setIsQueueDrawerOpenState(false);
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = 'none';
        navigator.mediaSession.metadata = null;
      } catch {}
    }
  }, [clearAudioStallTimer, clearNativeStallTimer]);

  const setAudioQuality = useCallback(
    (quality: AudioQuality) => {
      if (quality === audioQualityRef.current) return;
      setAudioQualityState(quality);
      showToast(
                  quality === 'hires' || quality === 'high'
            ? '320 kbps Studio Audio (Direct Hardware Output) active'
            : 'Data Saver Stream active'

      );

      const audio = audioRef.current;
      const track = currentTrackRef.current;
      if (track && !track.isLocal) {
        const rawUrl =
                    quality === 'hires' || quality === 'high'
            ? track.audioUrlHigh || track.audioUrl
            : track.audioUrlSaver || track.audioUrl;
        const nextUrl = rawUrl ? upgradeToHttpsUrl(rawUrl, true) : '';

        const bridge = getNativeBridge();
        if (bridge && activeEngineRef.current === 'native_android' && nextUrl) {
          const resumeAt = currentTimeRef.current || 0;
          bridge.playStream(
            toNativeStreamUrl(nextUrl),
            track.title,
            track.artistText,
            track.localizedSubtitle || track.album || 'SonicWave',
            upgradeToHttpsUrl(track.image, true) || '',
            track.duration || 0
          );
          if (resumeAt > 1) {
            window.setTimeout(() => bridge.seekTo(resumeAt), 350);
          }
          return;
        }

        if (audio && activeEngineRef.current === 'audio' && nextUrl) {
          const proxiedNext = nextUrl;
          if (proxiedNext !== audio.src) {
            const wasPlaying = !audio.paused;
            const resumeAt = audio.currentTime || 0;
            audio.src = proxiedNext;
            const onLoaded = () => {
              audio.currentTime = Math.min(resumeAt, audio.duration || resumeAt);
              audio.playbackRate = playbackSpeedRef.current;
              if (wasPlaying) {
                void audio.play().catch(() => {});
              }
              audio.removeEventListener('loadedmetadata', onLoaded);
            };
            audio.addEventListener('loadedmetadata', onLoaded);
          }
        }
      }
    },
    [showToast]
  );

  const setSleepTimer = useCallback(
    (mode: SleepTimerMode) => {
      setSleepTimerMode(mode);
      if (mode === 'off') {
        setSleepTimerSecondsLeft(null);
        showToast('Sleep timer turned off');
      } else if (mode === 'end_of_track') {
        setSleepTimerSecondsLeft(null);
        showToast('Sleep timer set · Pausing at end of track');
      } else {
        const mins = Number.parseInt(mode, 10);
        setSleepTimerSecondsLeft(mins * 60);
        showToast(`Sleep timer set for ${mins} minutes`);
      }
    },
    [showToast]
  );

  const setEqEnabled = useCallback(
    (enabled: boolean) => {
      setEqEnabledState(enabled);
      showToast(enabled ? 'Sound profile enabled (Direct Hardware Audio)' : 'Direct flat hardware output');
    },
    [showToast]
  );

  const applyEqPreset = useCallback(
    (preset: Exclude<EqualizerPresetId, 'custom'>) => {
      setEqEnabledState(true);
      setEqPreset(preset);
      setEqBands([...EQ_PRESETS[preset].gains]);
      showToast(`Sound profile: ${EQ_PRESETS[preset].label}`);
    },
    [showToast]
  );

  const setEqBandGain = useCallback((bandIndex: number, gainDb: number) => {
    setEqEnabledState(true);
    setEqPreset('custom');
    setEqBands((prev) => prev.map((val, idx) => (idx === bandIndex ? gainDb : val)));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space' && currentTrackRef.current) {
        e.preventDefault();
        togglePlayPause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePlayPause]);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = !currentTrack
          ? 'none'
          : isPlaying
          ? 'playing'
          : 'paused';
      } catch {}
    }
    if (currentTrack && isPlaying && activeEngineRef.current === 'youtube_iframe') {
      backgroundAudioKeepAlive.start();
    } else {
      backgroundAudioKeepAlive.stop();
    }
  }, [currentTrack, isPlaying]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;

    const safeSetHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {}
    };

    safeSetHandler('play', () => {
      if (!currentTrackRef.current) return;
      userPausedRef.current = false;
      const bridge = getNativeBridge();
      if (bridge && activeEngineRef.current === 'native_android') {
        haltAllOtherEnginesExcept('native_android');
        bridge.resume();
      } else if (activeEngineRef.current === 'youtube_iframe') {
        haltAllOtherEnginesExcept('youtube_iframe');
        youtubeIframeController.play();
        backgroundAudioKeepAlive.start();
        setIsPlaying(true);
      } else if (audioRef.current) {
        haltAllOtherEnginesExcept('audio');
        void audioRef.current.play().catch(() => {});
      }
    });

    safeSetHandler('pause', () => {
      userPausedRef.current = true;
      const bridge = getNativeBridge();
      if (bridge && activeEngineRef.current === 'native_android') {
        bridge.pause();
      } else if (activeEngineRef.current === 'youtube_iframe') {
        youtubeIframeController.pause();
        backgroundAudioKeepAlive.stop();
        setIsPlaying(false);
      } else if (audioRef.current) {
        audioRef.current.pause();
        setIsPlaying(false);
      }
    });

    safeSetHandler('previoustrack', () => {
      playPrevious();
    });

    safeSetHandler('nexttrack', () => {
      playNext();
    });

    safeSetHandler('seekbackward', (details) => {
      const skip = details?.seekOffset && details.seekOffset > 0 ? details.seekOffset : 10;
      const nowTime =
        activeEngineRef.current === 'native_android'
          ? currentTimeRef.current
          : activeEngineRef.current === 'youtube_iframe'
          ? youtubeIframeController.getCurrentTime()
          : audioRef.current?.currentTime || currentTimeRef.current;
      seekTo(Math.max(0, nowTime - skip));
    });

    safeSetHandler('seekforward', (details) => {
      const skip = details?.seekOffset && details.seekOffset > 0 ? details.seekOffset : 10;
      const nowTime =
        activeEngineRef.current === 'native_android'
          ? currentTimeRef.current
          : activeEngineRef.current === 'youtube_iframe'
          ? youtubeIframeController.getCurrentTime()
          : audioRef.current?.currentTime || currentTimeRef.current;
      const maxDur =
        activeEngineRef.current === 'native_android'
          ? durationRef.current
          : activeEngineRef.current === 'youtube_iframe'
          ? youtubeIframeController.getDuration() || durationRef.current
          : audioRef.current?.duration || durationRef.current;
      const target = maxDur > 0 ? Math.min(maxDur, nowTime + skip) : nowTime + skip;
      seekTo(target);
    });

    safeSetHandler('seekto', (details) => {
      if (typeof details?.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        seekTo(details.seekTime);
      }
    });

    return () => {
      safeSetHandler('play', null);
      safeSetHandler('pause', null);
      safeSetHandler('previoustrack', null);
      safeSetHandler('nexttrack', null);
      safeSetHandler('seekbackward', null);
      safeSetHandler('seekforward', null);
      safeSetHandler('seekto', null);
    };
  }, [haltAllOtherEnginesExcept, playNext, playPrevious, seekTo]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let resumeCheckTimer: number | null = null;

    const handleVisibilityChange = () => {
      if (!currentTrackRef.current) {
        backgroundAudioKeepAlive.stop();
        return;
      }

      if (activeEngineRef.current === 'native_android') {
        return;
      }

      if (document.hidden) {
        if (!userPausedRef.current && activeEngineRef.current === 'audio' && audioRef.current) {
          if (audioRef.current.paused && audioRef.current.src) {
            void audioRef.current.play().catch(() => {});
          }
        } else if (!userPausedRef.current && activeEngineRef.current === 'youtube_iframe') {
          backgroundAudioKeepAlive.start();
          youtubeIframeController.ensurePlayingIfActive();
          if (resumeCheckTimer !== null) window.clearTimeout(resumeCheckTimer);
          resumeCheckTimer = window.setTimeout(() => {
            if (!userPausedRef.current && activeEngineRef.current === 'youtube_iframe') {
              youtubeIframeController.ensurePlayingIfActive();
            }
          }, 200);
        } else {
          backgroundAudioKeepAlive.stop();
        }
      } else {
        if (activeEngineRef.current !== 'youtube_iframe' || userPausedRef.current) {
          backgroundAudioKeepAlive.stop();
        }

        const liveTime =
          activeEngineRef.current === 'youtube_iframe'
            ? youtubeIframeController.getCurrentTime()
            : audioRef.current?.currentTime || currentTimeRef.current;
        const liveDuration =
          activeEngineRef.current === 'youtube_iframe'
            ? youtubeIframeController.getDuration() || durationRef.current
            : audioRef.current?.duration || durationRef.current;

        if (Number.isFinite(liveTime)) {
          currentTimeRef.current = liveTime;
          setCurrentTime(liveTime);
        }
        if (Number.isFinite(liveDuration) && liveDuration > 0) {
          durationRef.current = liveDuration;
          setDuration(liveDuration);
          syncMediaSessionPosition(liveTime, liveDuration, true);
        }
      }

      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = !userPausedRef.current ? 'playing' : 'paused';
        } catch {}
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (resumeCheckTimer !== null) window.clearTimeout(resumeCheckTimer);
    };
  }, [syncMediaSessionPosition]);

  const playerContextValue = useMemo<PlayerContextValue>(
    () => ({
      currentTrack,
      userQueue,
      upNext,
      isPlaying,
      isLoadingAudio,
      isFetchingRadio,
      audioError,
      volume,
      isMuted,
      isShuffled,
      repeatMode,
      playbackSpeed,
      audioQuality,
      sleepTimerMode,
      sleepTimerSecondsLeft,
      autoPlayRadio,
      eqEnabled,
      eqPreset,
      eqBands,
      isNowPlayingOpen,
      isQueueDrawerOpen,
      isEqualizerOpen,
      toastMessage,
      setIsNowPlayingOpen,
      setIsQueueDrawerOpen,
      setIsEqualizerOpen,
      showToast,
      playTrack,
      playTrackList,
      togglePlayPause,
      playNext,
      playPrevious,
      seekTo,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeatMode,
      playNextTrack,
      addToQueue,
      moveUserQueueTrack,
      moveUpNextTrack,
      reorderUserQueue,
      reorderUpNext,
      removeFromUserQueue,
      removeFromUpNext,
      clearUserQueue,
      jumpToUserQueueIndex,
      jumpToUpNextIndex,
      setPlaybackSpeed,
      setAudioQuality,
      setSleepTimer,
      setAutoPlayRadio,
      setEqEnabled,
      applyEqPreset,
      setEqBandGain,
      stopPlayback,
    }),
    [
      currentTrack,
      userQueue,
      upNext,
      isPlaying,
      isLoadingAudio,
      isFetchingRadio,
      audioError,
      volume,
      isMuted,
      isShuffled,
      repeatMode,
      playbackSpeed,
      audioQuality,
      sleepTimerMode,
      sleepTimerSecondsLeft,
      autoPlayRadio,
      eqEnabled,
      eqPreset,
      eqBands,
      isNowPlayingOpen,
      isQueueDrawerOpen,
      isEqualizerOpen,
      toastMessage,
      setIsNowPlayingOpen,
      setIsQueueDrawerOpen,
      setIsEqualizerOpen,
      showToast,
      playTrack,
      playTrackList,
      togglePlayPause,
      playNext,
      playPrevious,
      seekTo,
      setVolume,
      toggleMute,
      toggleShuffle,
      cycleRepeatMode,
      playNextTrack,
      addToQueue,
      moveUserQueueTrack,
      moveUpNextTrack,
      reorderUserQueue,
      reorderUpNext,
      removeFromUserQueue,
      removeFromUpNext,
      clearUserQueue,
      jumpToUserQueueIndex,
      jumpToUpNextIndex,
      setPlaybackSpeed,
      setAudioQuality,
      setSleepTimer,
      setAutoPlayRadio,
      setEqEnabled,
      applyEqPreset,
      setEqBandGain,
      stopPlayback,
    ]
  );

  const progressContextValue = useMemo<PlayerProgressValue>(
    () => ({ currentTime, duration }),
    [currentTime, duration]
  );

  return (
    <PlayerContext.Provider value={playerContextValue}>
      <PlayerProgressContext.Provider value={progressContextValue}>
        {children}
      </PlayerProgressContext.Provider>
    </PlayerContext.Provider>
  );
};

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used inside PlayerProvider');
  return ctx;
}

export function usePlayerProgress(): PlayerProgressValue {
  return useContext(PlayerProgressContext);
}
