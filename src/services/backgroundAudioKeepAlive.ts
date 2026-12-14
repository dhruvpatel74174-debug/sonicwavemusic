/**
 * Silent Background Audio Keep-Alive
 * Starts immediately on user Play gesture so Android Chrome & iOS Safari
 * keep the top-level MediaSession and audio wake-lock active before the tab is hidden.
 */

function createSilentWavBlobUrl(durationSeconds = 4, sampleRate = 8000): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return null;
  }

  try {
    const numChannels = 1;
    const bitsPerSample = 8;
    const numSamples = durationSeconds * sampleRate;
    const dataByteLength = numSamples * numChannels * (bitsPerSample / 8);
    const buffer = new ArrayBuffer(44 + dataByteLength);
    const view = new DataView(buffer);

    const writeStr = (offset: number, value: string) => {
      for (let i = 0; i < value.length; i++) {
        view.setUint8(offset + i, value.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataByteLength, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
    view.setUint16(32, numChannels * (bitsPerSample / 8), true);
    view.setUint16(34, bitsPerSample, true);
    writeStr(36, 'data');
    view.setUint32(40, dataByteLength, true);

    const pcm = new Uint8Array(buffer, 44);
    pcm.fill(128);

    const blob = new Blob([buffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

class BackgroundAudioKeepAlive {
  private audio: HTMLAudioElement | null = null;
  private keepAliveInterval: number | null = null;

  private ensureElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (this.audio) return this.audio;

    const url = createSilentWavBlobUrl(4, 8000);
    if (!url) return null;

    const el = new Audio(url);
    el.loop = true;
    el.preload = 'auto';
    el.volume = 0.005;
    el.setAttribute('playsinline', 'true');
    this.audio = el;
    return el;
  }

  public start(): void {
    const el = this.ensureElement();
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
    }
    if (this.keepAliveInterval === null && typeof window !== 'undefined') {
      this.keepAliveInterval = window.setInterval(() => {
        const w = window as any;
        if (w.__psUserPaused) return;
        if (this.audio && this.audio.paused) {
          void this.audio.play().catch(() => {});
        }
        if (document.hidden && typeof w.__psEnsureYt === 'function') {
          w.__psEnsureYt();
        }
      }, 600);
    }
  }

  public pause(): void {
    this.stop();
  }

  public stop(): void {
    if (this.keepAliveInterval !== null && typeof window !== 'undefined') {
      window.clearInterval(this.keepAliveInterval);
      this.keepAliveInterval = null;
    }
    if (this.audio) {
      this.audio.pause();
      try {
        this.audio.currentTime = 0;
      } catch {}
    }
  }
}

export const backgroundAudioKeepAlive = new BackgroundAudioKeepAlive();

if (typeof document !== 'undefined' && !(window as any).__psKeepAliveVisBound) {
  (window as any).__psKeepAliveVisBound = true;
  document.addEventListener('visibilitychange', () => {
    const w = window as any;
    if (!w.__psUserPaused) {
      backgroundAudioKeepAlive.start();
      if (typeof w.__psEnsureYt === 'function') {
        w.__psEnsureYt();
        window.setTimeout(() => w.__psEnsureYt?.(), 150);
        window.setTimeout(() => w.__psEnsureYt?.(), 450);
      }
    }
  });
}
