/**
 * Lightweight Silent Background Audio Keep-Alive
 * Mobile browsers (Android Chrome, iOS Safari, installed PWAs) require an active
 * top-level <audio> media session to keep Media Session lock-screen/notification
 * controls attached and prevent suspension when playing via a cross-origin YouTube IFrame.
 *
 * Generates a tiny (~16KB) in-memory 2-second mono PCM silent WAV Blob URL with zero network cost.
 */

function createSilentWavBlobUrl(durationSeconds = 2, sampleRate = 8000): string | null {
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
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
    view.setUint16(32, numChannels * (bitsPerSample / 8), true);
    view.setUint16(34, bitsPerSample, true);
    writeStr(36, 'data');
    view.setUint32(40, dataByteLength, true);

    // 8-bit unsigned PCM silence is 128 (0x80)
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
  private blobUrl: string | null = null;

  private ensureElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    if (this.audio) return this.audio;

    const url = createSilentWavBlobUrl(2, 8000);
    if (!url) return null;

    this.blobUrl = url;
    const el = new Audio(url);
    el.loop = true;
    el.preload = 'auto';
    el.volume = 0.01; // Near-silent non-zero volume so OS retains top-level MediaSession focus
    el.setAttribute('playsinline', 'true');
    this.audio = el;
    return el;
  }

  public start(): void {
    const el = this.ensureElement();
    if (!el) return;
    if (!el.paused) return;
    void el.play().catch(() => {
      // Autoplay restriction before gesture — will start on next user gesture
    });
  }

  public pause(): void {
    if (this.audio && !this.audio.paused) {
      this.audio.pause();
    }
  }

  public stop(): void {
    if (this.audio) {
      this.audio.pause();
      try {
        this.audio.currentTime = 0;
      } catch {
        // Ignore
      }
    }
  }
}

export const backgroundAudioKeepAlive = new BackgroundAudioKeepAlive();

if(typeof document!=='undefined'){document.addEventListener('visibilitychange',function(){const w=window as any;if(!w.__psUserPaused){backgroundAudioKeepAlive.start();w.__psEnsureYt&&w.__psEnsureYt();}});}