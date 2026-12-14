import React, { useEffect, useMemo, useRef } from 'react';
import {
  ChevronDown,
  Loader2,
  Mic2,
  Pause,
  Play,
  Share2,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { LyricsResult, Track } from '../types/music';
import { usePlayerProgress } from '../context/PlayerContext';
import { formatDuration } from '../utils/format';
import { useSwipeDownToClose } from '../hooks/useSwipeDownToClose';

interface FullScreenLyricsModalProps {
  open: boolean;
  track: Track;
  lyricsData: LyricsResult | null;
  loadingLyrics: boolean;
  backgroundColor: string;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  onClose: () => void;
  onSeekTo: (time: number) => void;
  onTogglePlayPause: () => void;
  onPlayPrevious: () => void;
  onPlayNext: () => void;
  onShareLyrics: (activeLineText?: string | null) => void;
  onArtistTap: () => void;
}

const LyricsModalSeekBar: React.FC<{ onSeekTo: (time: number) => void }> = React.memo(
  ({ onSeekTo }) => {
    const { currentTime, duration } = usePlayerProgress();
    const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

    return (
      <div className="mb-3">
        <div className="group relative w-full h-5 flex items-center">
          <div className="w-full h-1.5 bg-white/25 rounded-full overflow-hidden">
            <div
              className="h-full bg-white group-hover:bg-[#1DB954] transition-colors"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.5}
            value={currentTime}
            onChange={(e) => onSeekTo(Number(e.target.value))}
            aria-label="Seek track position"
            className="spotify-range absolute inset-0 w-full h-full"
          />
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-white/75 mt-0.5">
          <span>{formatDuration(currentTime)}</span>
          <span>{formatDuration(duration)}</span>
        </div>
      </div>
    );
  }
);

const ActiveLyricsBody: React.FC<{
  track: Track;
  lyricsData: LyricsResult | null;
  loadingLyrics: boolean;
  onSeekTo: (time: number) => void;
  activeLineTextRef: React.MutableRefObject<string | null>;
}> = React.memo(({ track, lyricsData, loadingLyrics, onSeekTo, activeLineTextRef }) => {
  const { currentTime } = usePlayerProgress();
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const activeLyricIndex = useMemo(() => {
    if (!lyricsData?.synced || lyricsData.lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyricsData.lines.length; i++) {
      const lineTime = lyricsData.lines[i].time;
      if (lineTime !== null && currentTime >= lineTime - 0.15) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyricsData, currentTime]);

  useEffect(() => {
    if (lyricsData && lyricsData.lines.length > 0) {
      activeLineTextRef.current =
        lyricsData.synced && activeLyricIndex >= 0
          ? lyricsData.lines[activeLyricIndex]?.text || null
          : lyricsData.lines[0]?.text || null;
    } else {
      activeLineTextRef.current = null;
    }
  }, [lyricsData, activeLyricIndex, activeLineTextRef]);

  // Smooth auto-scroll to active synced lyric line
  useEffect(() => {
    if (activeLyricIndex >= 0 && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeLyricIndex]);

  if (loadingLyrics) {
    return (
      <div className="space-y-5 py-6">
        {[75, 92, 68, 84, 60, 88, 72, 80, 64].map((w, idx) => (
          <div
            key={idx}
            className="h-7 sm:h-8 rounded-lg shimmer"
            style={{ width: `${w}%` }}
          />
        ))}
      </div>
    );
  }

  if (lyricsData && lyricsData.lines.length > 0) {
    return (
      <div className="space-y-5 pb-20">
        {lyricsData.synced && (
          <p className="text-xs font-medium text-white/60 mb-4">
            Tap any line to jump straight to that moment
          </p>
        )}

        {lyricsData.lines.map((line, idx) => {
          const isCurrent = lyricsData.synced && idx === activeLyricIndex;
          const isPast =
            lyricsData.synced && activeLyricIndex >= 0 && idx < activeLyricIndex;

          if (lyricsData.synced && line.time !== null) {
            return (
              <button
                key={`${idx}-${line.time}`}
                ref={isCurrent ? activeLineRef : null}
                type="button"
                onClick={() => onSeekTo(line.time!)}
                className={`block w-full text-left font-[var(--font-display)] font-extrabold leading-tight tracking-tight transition-all duration-300 active:scale-[0.98] cursor-pointer ${
                  isCurrent
                    ? 'text-2xl sm:text-4xl text-white drop-shadow-sm'
                    : isPast
                    ? 'text-xl sm:text-3xl text-white/40 hover:text-white/75'
                    : 'text-xl sm:text-3xl text-white/65 hover:text-white/95'
                }`}
              >
                {line.text}
              </button>
            );
          }

          return (
            <p
              key={idx}
              className="text-xl sm:text-3xl font-bold text-white/90 leading-snug font-[var(--font-display)]"
            >
              {line.text}
            </p>
          );
        })}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col items-center justify-center text-center py-20 px-4">
      <Mic2 size={38} className="text-white/40 mb-4" />
      <p className="text-xl font-extrabold text-white mb-2">
        Lyrics aren’t available yet
      </p>
      <p className="text-sm text-white/70 max-w-xs leading-relaxed">
        We couldn’t locate synced lyrics for “{track.title}” right now. Enjoy the track and
        check back later.
      </p>
    </div>
  );
});

export const FullScreenLyricsModal: React.FC<FullScreenLyricsModalProps> = React.memo(({
  open,
  track,
  lyricsData,
  loadingLyrics,
  backgroundColor,
  isPlaying,
  isLoadingAudio,
  onClose,
  onSeekTo,
  onTogglePlayPause,
  onPlayPrevious,
  onPlayNext,
  onShareLyrics,
  onArtistTap,
}) => {
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const activeLineTextRef = useRef<string | null>(null);

  const { touchHandlers, sheetTransformStyle } = useSwipeDownToClose({
    isOpen: open,
    onClose,
    scrollContainerRef: lyricsScrollRef,
  });

  return (
    <div
      {...touchHandlers}
      className={`spotify-sheet fixed inset-0 z-[65] flex flex-col overflow-hidden ${
        open
          ? 'gpu-sheet-open opacity-100 pointer-events-auto'
          : 'gpu-sheet-closed opacity-0 pointer-events-none'
      }`}
      style={{
        background: `linear-gradient(180deg, ${backgroundColor} 0%, #121212 100%)`,
        ...sheetTransformStyle,
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Full-screen synced lyrics"
      aria-hidden={!open}
    >
      {/* Subtle contrast scrim for consistent readability */}
      <div className="absolute inset-0 bg-black/20 pointer-events-none" />

      {/* Top Pill Drag Handle */}
      <div
        data-sheet-drag-zone="true"
        className="relative z-10 flex justify-center pt-2.5 pb-0.5 pt-safe bg-black/35 shrink-0 touch-none"
      >
        <span className="w-10 h-1 rounded-full bg-white/35" />
      </div>

      {/* Sticky Mini-Header (no backdrop-blur over scrolling text for locked 60fps mobile scroll) */}
      <header
        data-sheet-drag-zone="true"
        className="relative z-10 flex items-center justify-between px-4 sm:px-8 py-3 bg-black/35 border-b border-white/10 shrink-0"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close lyrics"
          className="w-10 h-10 rounded-full bg-black/35 hover:bg-black/55 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer"
        >
          <ChevronDown size={22} />
        </button>

        <div className="min-w-0 flex-1 text-center px-3">
          <p className="text-sm sm:text-base font-extrabold text-white truncate">{track.title}</p>
          <button
            type="button"
            onClick={onArtistTap}
            className="text-xs font-medium text-white/75 hover:text-white truncate max-w-full cursor-pointer"
          >
            {track.artistText}
          </button>
        </div>

        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/35 text-[11px] font-semibold text-white/90 shrink-0">
          <Mic2 size={12} className="text-[#1DB954]" />
          <span>{lyricsData?.synced ? 'Synced' : 'Lyrics'}</span>
        </span>
      </header>

      {/* Scrollable Interactive Lyrics Canvas (only subscribes to live progress while open) */}
      <div
        ref={lyricsScrollRef}
        className="relative z-10 flex-1 overflow-y-auto smooth-scroll-surface px-6 sm:px-12 py-10 max-w-3xl w-full mx-auto"
      >
        {open && (
          <ActiveLyricsBody
            track={track}
            lyricsData={lyricsData}
            loadingLyrics={loadingLyrics}
            onSeekTo={onSeekTo}
            activeLineTextRef={activeLineTextRef}
          />
        )}
      </div>

      {/* Sticky Bottom Controls: Seek Bar + Play/Pause + Share */}
      <footer className="relative z-10 px-5 sm:px-8 pt-3 pb-5 pb-safe bg-black/60 border-t border-white/10 shrink-0">
        <div className="max-w-xl mx-auto">
          {open && <LyricsModalSeekBar onSeekTo={onSeekTo} />}

          {/* Controls Row */}
          <div className="flex items-center justify-between">
            <div className="w-10" />

            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={onPlayPrevious}
                aria-label="Previous track"
                className="p-2 text-white/85 hover:text-white active:scale-95 transition-transform cursor-pointer"
              >
                <SkipBack size={24} fill="currentColor" />
              </button>

              <button
                type="button"
                onClick={onTogglePlayPause}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="w-14 h-14 rounded-full bg-white text-black hover:scale-105 active:scale-95 flex items-center justify-center shadow-xl transition-transform cursor-pointer"
              >
                {isLoadingAudio ? (
                  <Loader2 size={24} className="animate-spin" />
                ) : isPlaying ? (
                  <Pause size={24} fill="currentColor" />
                ) : (
                  <Play size={24} fill="currentColor" className="ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onPlayNext}
                aria-label="Next track"
                className="p-2 text-white/85 hover:text-white active:scale-95 transition-transform cursor-pointer"
              >
                <SkipForward size={24} fill="currentColor" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => onShareLyrics(activeLineTextRef.current)}
              aria-label="Share lyrics"
              title="Share lyrics"
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer"
            >
              <Share2 size={17} />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
});
