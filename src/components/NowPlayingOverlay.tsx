import { youtubeIframeController } from '../services/youtubeIframePlayer';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  Gauge,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Moon,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  UserCheck,
  UserPlus,
  Wifi,
} from 'lucide-react';
import {
  ArtistProfile,
  ArtistRef,
  LyricsResult,
  PlaybackSpeed,
  SleepTimerMode,
  Track,
} from '../types/music';
import { useGuest } from '../context/GuestContext';
import { EQ_PRESETS, usePlayer, usePlayerProgress } from '../context/PlayerContext';
import { fetchArtistProfile, fetchTrackLyrics } from '../services/saavnApi';
import {
  ArtworkPalette,
  extractArtworkPalette,
  getFallbackPalette,
} from '../utils/colorExtract';
import { formatCount, formatDuration } from '../utils/format';
import { ArtistPickerSheet } from './ArtistPickerSheet';
import { FullScreenLyricsModal } from './FullScreenLyricsModal';
import { MediaArtwork } from './MediaArtwork';
import { useSwipeDownToClose } from '../hooks/useSwipeDownToClose';

interface NowPlayingOverlayProps {
  onSelectArtist: (artist: ArtistRef) => void;
  onRequestAddToPlaylist: (track: Track) => void;
}

const SPEED_OPTIONS: PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2];

const SLEEP_OPTIONS: Array<{ mode: SleepTimerMode; label: string }> = [
  { mode: 'off', label: 'Off' },
  { mode: '15', label: '15m' },
  { mode: '30', label: '30m' },
  { mode: '45', label: '45m' },
  { mode: '60', label: '60m' },
  { mode: 'end_of_track', label: 'End of Track' },
];

function computeActiveLyricIndex(lyricsData: LyricsResult | null, currentTime: number): number {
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
}

const NowPlayingSeekBar: React.FC<{ onSeekTo: (time: number) => void }> = React.memo(
  ({ onSeekTo }) => {
    const { currentTime, duration } = usePlayerProgress();
    const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

    return (
      <div className="w-full mb-4">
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
        <div className="flex items-center justify-between text-xs font-mono tabular-nums text-white/70 mt-1">
          <span>{formatDuration(currentTime)}</span>
          <span>{formatDuration(duration)}</span>
        </div>
      </div>
    );
  }
);

const NowPlayingLiveLyricTicker: React.FC<{
  lyricsData: LyricsResult | null;
  loadingLyrics: boolean;
  onOpenFullLyrics: () => void;
}> = React.memo(({ lyricsData, loadingLyrics, onOpenFullLyrics }) => {
  const { currentTime } = usePlayerProgress();

  const liveTickerLine = useMemo(() => {
    if (!lyricsData || lyricsData.lines.length === 0) return null;
    if (lyricsData.synced) {
      const idx = computeActiveLyricIndex(lyricsData, currentTime);
      if (idx >= 0) return lyricsData.lines[idx]?.text || null;
    }
    return lyricsData.lines[0]?.text || null;
  }, [lyricsData, currentTime]);

  return (
    <div className="w-full min-h-[26px] mb-2 flex items-center">
      {loadingLyrics ? (
        <div className="h-3.5 w-3/5 rounded shimmer" />
      ) : liveTickerLine ? (
        <button
          type="button"
          onClick={onOpenFullLyrics}
          className="w-full text-left flex items-center gap-1.5 group cursor-pointer"
          title="Open synced lyrics"
        >
          <Mic2 size={12} className="text-[#1DB954] shrink-0" />
          <span
            key={liveTickerLine}
            className="animate-lyric-fade text-xs sm:text-sm font-semibold text-white/85 group-hover:text-white truncate"
          >
            {liveTickerLine}
          </span>
        </button>
      ) : null}
    </div>
  );
});

const NowPlayingLyricsPreviewCard: React.FC<{
  trackTitle: string;
  lyricsData: LyricsResult | null;
  loadingLyrics: boolean;
  cardColor: string;
  onOpenFullLyrics: () => void;
}> = React.memo(({ trackTitle, lyricsData, loadingLyrics, cardColor, onOpenFullLyrics }) => {
  const { currentTime } = usePlayerProgress();

  const activeLyricIndex = useMemo(
    () => computeActiveLyricIndex(lyricsData, currentTime),
    [lyricsData, currentTime]
  );

  const previewLyrics = useMemo(() => {
    if (!lyricsData || lyricsData.lines.length === 0) return [];
    if (!lyricsData.synced) {
      return lyricsData.lines.slice(0, 5).map((line, i) => ({
        line,
        originalIndex: i,
      }));
    }
    const center = activeLyricIndex >= 0 ? activeLyricIndex : 0;
    const start = Math.max(0, center - 1);
    const end = Math.min(lyricsData.lines.length, start + 5);
    return lyricsData.lines.slice(start, end).map((line, offset) => ({
      line,
      originalIndex: start + offset,
    }));
  }, [lyricsData, activeLyricIndex]);

  return (
    <section
      onClick={onOpenFullLyrics}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpenFullLyrics();
      }}
      className="rounded-2xl p-5 shadow-xl shadow-black/40 border border-white/10 transition-transform active:scale-[0.99] cursor-pointer"
      style={{ backgroundColor: cardColor }}
    >
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-extrabold text-white tracking-tight">
            Lyrics preview
          </h3>
          {lyricsData?.synced && (
            <span className="px-2 py-0.5 rounded-full bg-black/25 text-[10px] font-bold text-white/90">
              Synced
            </span>
          )}
        </div>
        <span className="w-8 h-8 rounded-full bg-black/25 text-white flex items-center justify-center">
          <Maximize2 size={14} />
        </span>
      </div>

      {loadingLyrics ? (
        <div className="space-y-2.5 mb-5">
          <div className="h-4 w-4/5 rounded shimmer" />
          <div className="h-4 w-11/12 rounded shimmer" />
          <div className="h-4 w-3/4 rounded shimmer" />
          <div className="h-4 w-2/3 rounded shimmer" />
        </div>
      ) : previewLyrics.length > 0 ? (
        <div className="space-y-2 mb-5">
          {previewLyrics.map(({ line, originalIndex }) => {
            const isCurrent =
              lyricsData?.synced && originalIndex === activeLyricIndex;
            return (
              <p
                key={`${originalIndex}-${line.time ?? 'p'}`}
                className={`font-[var(--font-display)] font-bold leading-snug transition-colors duration-200 ${
                  isCurrent
                    ? 'text-lg sm:text-xl text-white'
                    : 'text-base sm:text-lg text-white/60'
                }`}
              >
                {line.text}
              </p>
            );
          })}
        </div>
      ) : (
        <p className="text-sm font-medium text-white/75 mb-5 leading-relaxed">
          Lyrics aren’t available for “{trackTitle}” yet. Tap to check full lyrics view.
        </p>
      )}

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenFullLyrics();
        }}
        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white hover:bg-white/90 active:scale-95 text-black text-xs font-extrabold shadow-md transition-transform cursor-pointer"
      >
        <span>Show lyrics</span>
      </button>
    </section>
  );
});

export const NowPlayingOverlay: React.FC<NowPlayingOverlayProps> = React.memo(({
  onSelectArtist,
  onRequestAddToPlaylist,
}) => {
  const {
    isLiked,
    toggleLike,
    isDownloaded,
    isDownloading,
    downloadTrackForOffline,
    isFollowingArtist,
    toggleFollowArtist,
  } = useGuest();

  const {
    currentTrack,
    userQueue,
    upNext,
    isPlaying,
    isLoadingAudio,
    isShuffled,
    repeatMode,
    playbackSpeed,
    audioQuality,
    sleepTimerMode,
    sleepTimerSecondsLeft,
    autoPlayRadio,
    eqEnabled,
    eqPreset,
    isNowPlayingOpen,
    setIsNowPlayingOpen,
    setIsQueueDrawerOpen,
    setIsEqualizerOpen,
    showToast,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    toggleShuffle,
    cycleRepeatMode,
    setPlaybackSpeed,
    setAudioQuality,
    setSleepTimer,
    setAutoPlayRadio,
  } = usePlayer();

  const [fullLyricsOpen, setFullLyricsOpen] = useState(false);
  const [artistSheetOpen, setArtistSheetOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const [lyricsCache] = useState<Map<string, LyricsResult | null>>(() => new Map());
  const [lyricsData, setLyricsData] = useState<LyricsResult | null>(null);
  const [loadingLyrics, setLoadingLyrics] = useState(false);

  const [artistProfileCache] = useState<Map<string, ArtistProfile>>(() => new Map());
  const [primaryArtistProfile, setPrimaryArtistProfile] = useState<ArtistProfile | null>(null);
  const [loadingArtistCard, setLoadingArtistCard] = useState(false);

  const [palette, setPalette] = useState<ArtworkPalette>(() =>
    getFallbackPalette(currentTrack?.title || 'SonicWave')
  );

  const menuRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const { touchHandlers, sheetTransformStyle } = useSwipeDownToClose({
    isOpen: isNowPlayingOpen,
    onClose: () => setIsNowPlayingOpen(false),
    scrollContainerRef,
    disabled: fullLyricsOpen || artistSheetOpen,
  });

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [menuOpen]);

  // Reset sub-sheets & scroll to top when overlay closes
  useEffect(() => {
    if (!isNowPlayingOpen) {
      setFullLyricsOpen(false);
      setArtistSheetOpen(false);
      setMenuOpen(false);
    } else if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [isNowPlayingOpen]);

  // Extract dominant artwork color palette whenever active track changes
  useEffect(() => {
    if (!currentTrack) return;
    let cancelled = false;
    setPalette(getFallbackPalette(currentTrack.title));
    extractArtworkPalette(currentTrack.image, currentTrack.title).then((nextPalette) => {
      if (!cancelled) setPalette(nextPalette);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, currentTrack?.image, currentTrack?.title]);

  // Fetch synced/plain lyrics whenever track changes while Now Playing is open
  useEffect(() => {
    if (!isNowPlayingOpen || !currentTrack) return;

    if (lyricsCache.has(currentTrack.id)) {
      setLyricsData(lyricsCache.get(currentTrack.id) ?? null);
      setLoadingLyrics(false);
      return;
    }

    let cancelled = false;
    setLoadingLyrics(true);
    setLyricsData(null);

    fetchTrackLyrics(currentTrack)
      .then((res) => {
        if (!cancelled) {
          lyricsCache.set(currentTrack.id, res);
          setLyricsData(res);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLyrics(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isNowPlayingOpen, currentTrack?.id, lyricsCache]);

  // Fetch primary artist profile for the scrollable "About the artist" card
  const primaryArtist = currentTrack?.artists[0];
  useEffect(() => {
    if (!isNowPlayingOpen || !primaryArtist?.name) return;
    const cacheKey = `${primaryArtist.id}::${primaryArtist.name.toLowerCase()}`;

    if (artistProfileCache.has(cacheKey)) {
      setPrimaryArtistProfile(artistProfileCache.get(cacheKey) || null);
      setLoadingArtistCard(false);
      return;
    }

    let cancelled = false;
    setLoadingArtistCard(true);
    setPrimaryArtistProfile(null);

    fetchArtistProfile(primaryArtist.id, primaryArtist.name, primaryArtist.image || currentTrack?.image)
      .then((prof) => {
        if (!cancelled) {
          artistProfileCache.set(cacheKey, prof);
          setPrimaryArtistProfile(prof);
        }
      })
      .catch(() => {
        if (!cancelled) setPrimaryArtistProfile(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingArtistCard(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isNowPlayingOpen,
    primaryArtist?.id,
    primaryArtist?.name,
    primaryArtist?.image,
    currentTrack?.image,
    artistProfileCache,
  ]);

  if (!currentTrack) return null;

  const liked = isLiked(currentTrack.id);
  const upcomingCount = userQueue.length + upNext.length;
  const eqLabel = !eqEnabled
    ? 'Off'
    : eqPreset === 'custom'
    ? 'Custom'
    : EQ_PRESETS[eqPreset].label;

  const navigateToArtist = (artist: ArtistRef) => {
    setArtistSheetOpen(false);
    setFullLyricsOpen(false);
    setIsNowPlayingOpen(false);
    onSelectArtist(artist);
  };

  // Multi-artist bottom sheet picker if >1 artist; direct navigation if 1 artist
  const handleArtistAreaTap = () => {
    if (currentTrack.artists.length > 1) {
      setArtistSheetOpen(true);
    } else if (currentTrack.artists[0]) {
      navigateToArtist(currentTrack.artists[0]);
    }
  };

  const handleShare = async (includeLyric = false, lyricQuote?: string | null) => {
    const fallbackLine = lyricsData?.lines[0]?.text || null;
    const chosenLine = lyricQuote || fallbackLine;
    const lyricSnippet =
      includeLyric && chosenLine ? `“${chosenLine}”\n— ` : '';
    const shareText = `${lyricSnippet}${currentTrack.title} by ${currentTrack.artistText} on SonicWave`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: currentTrack.title,
          text: shareText,
          url: window.location.href,
        });
        return;
      }
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
        showToast(includeLyric ? 'Lyric quote copied to clipboard' : 'Track info copied to clipboard');
      }
    } catch {
      // User dismissed share sheet
    }
  };

  const aboutArtistRef: ArtistRef = {
    id: primaryArtistProfile?.id || primaryArtist?.id || 'name:artist',
    name: primaryArtistProfile?.name || primaryArtist?.name || 'Artist',
    image: primaryArtistProfile?.image || primaryArtist?.image || currentTrack.image,
  };
  const followingPrimaryArtist = isFollowingArtist(aboutArtistRef.id, aboutArtistRef.name);

  return (
    <>
      <div
        {...touchHandlers}
        className={`spotify-sheet fixed inset-0 z-50 flex flex-col overflow-hidden ${
          isNowPlayingOpen
            ? 'gpu-sheet-open opacity-100 pointer-events-auto'
            : 'gpu-sheet-closed opacity-0 pointer-events-none'
        }`}
        style={{
          background: `linear-gradient(180deg, ${palette.bgColor} 0%, #121212 52%, #000000 100%)`,
          ...sheetTransformStyle,
        }}
        role="dialog"
        aria-modal="true"
        aria-label="Now Playing"
        aria-hidden={!isNowPlayingOpen}
      >
        {/* Top Visible Pill Drag Bar */}
        <div
          data-sheet-drag-zone="true"
          className="flex justify-center pt-2.5 pb-0.5 pt-safe shrink-0 relative z-20 touch-none"
        >
          <span className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        {/* Top Sticky Header */}
        <header
          data-sheet-drag-zone="true"
          className="flex items-center justify-between px-4 sm:px-8 py-2.5 shrink-0 relative z-20"
        >
          <button
            type="button"
            onClick={() => setIsNowPlayingOpen(false)}
            aria-label="Close Now Playing"
            className="w-10 h-10 rounded-full bg-black/30 hover:bg-black/55 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer"
          >
            <ChevronDown size={22} />
          </button>

          <div className="text-center min-w-0 px-3 flex-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/70">
              Playing from
            </p>
            <p className="text-xs font-bold text-white truncate max-w-[220px] sm:max-w-sm mx-auto">
              {currentTrack.localizedSubtitle || currentTrack.album}
            </p>
            <div className="flex items-center justify-center flex-wrap gap-1.5 mt-1">
              {audioQuality === 'hires' && (
                <button
                  type="button"
                  onClick={() => setMenuOpen(true)}
                  className="hires-studio-badge inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#1DB954]/25 via-amber-400/20 to-[#1DB954]/25 border border-[#1DB954]/55 text-[10px] font-extrabold tracking-[0.12em] uppercase text-white cursor-pointer"
                  title="Hi-Res Studio / 4K native hardware audio active"
                >
                  <span className="flex items-end gap-[2px] h-2.5" aria-hidden="true">
                    <span className="w-[2px] h-full bg-[#1DB954] rounded-xs eq-bar" style={{ animationDelay: '0ms' }} />
                    <span className="w-[2px] h-full bg-amber-300 rounded-xs eq-bar" style={{ animationDelay: '160ms' }} />
                    <span className="w-[2px] h-full bg-[#1DB954] rounded-xs eq-bar" style={{ animationDelay: '320ms' }} />
                  </span>
                  <span>HI-RES STUDIO</span>
                </button>
              )}
              {sleepTimerMode !== 'off' && (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1DB954]/20 text-[#1DB954] text-[10px] font-mono tabular-nums font-semibold">
                  <Moon size={10} />
                  <span>
                    {sleepTimerMode === 'end_of_track'
                      ? 'Pausing at end of track'
                      : `Sleep in ${formatDuration(sleepTimerSecondsLeft || 0)}`}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Queue Icon Button */}
            <button
              type="button"
              onClick={() => setIsQueueDrawerOpen(true)}
              aria-label="Open Queue Drawer"
              title="Queue"
              className="relative w-10 h-10 rounded-full bg-black/30 hover:bg-black/55 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer"
            >
              <ListMusic size={19} />
              {upcomingCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#1DB954] text-black text-[9px] font-mono font-extrabold flex items-center justify-center">
                  {upcomingCount > 99 ? '99+' : upcomingCount}
                </span>
              )}
            </button>

            {/* 3-Dots Audio Controls Menu */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Playback settings menu"
                className="w-10 h-10 rounded-full bg-black/30 hover:bg-black/55 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer"
              >
                <MoreVertical size={19} />
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-full mt-2 w-72 sm:w-80 bg-[#242424] border border-white/10 rounded-xl shadow-2xl p-4 space-y-4 z-50 max-h-[75vh] overflow-y-auto">
                  {/* Playback Speed */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                        <Gauge size={14} className="text-[#1DB954]" />
                        Playback Speed
                      </span>
                      <span className="text-xs font-mono text-[#1DB954]">{playbackSpeed}x</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {SPEED_OPTIONS.map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setPlaybackSpeed(sp)}
                          className={`py-1.5 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer ${
                            playbackSpeed === sp
                              ? 'bg-[#1DB954] text-black font-bold'
                              : 'bg-[#181818] text-white hover:bg-[#323232]'
                          }`}
                        >
                          {sp}x
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Audio Quality Switcher (Hi-Res Studio / 320 kbps / 160 kbps) */}
                  <div className="pt-3 border-t border-white/10">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white mb-2">
                      <Wifi size={14} className="text-[#1DB954]" />
                      <span>Audio Quality</span>
                    </div>
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setAudioQuality('hires')}
                        className={`w-full px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer border flex items-center justify-between gap-2 ${
                          audioQuality === 'hires'
                            ? 'bg-gradient-to-r from-[#1DB954]/20 via-amber-400/15 to-[#1DB954]/20 border-[#1DB954] text-white'
                            : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:text-white'
                        }`}
                      >
                        <div>
                          <p className="text-xs font-extrabold flex items-center gap-1.5">
                            <Sparkles size={12} className="text-amber-300" />
                            <span>Hi-Res Studio / 4K Audio</span>
                          </p>
                          <p className="text-[10px] opacity-85 mt-0.5">
                            Direct 320kbps+ Hardware Output · Zero Resampling
                          </p>
                        </div>
                        {audioQuality === 'hires' && (
                          <span className="px-1.5 py-0.5 rounded bg-[#1DB954] text-black text-[9px] font-extrabold uppercase shrink-0">
                            ON
                          </span>
                        )}
                      </button>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setAudioQuality('high')}
                          className={`px-3 py-2 rounded-lg text-left transition-colors cursor-pointer border ${
                            audioQuality === 'high'
                              ? 'bg-[#1DB954]/15 border-[#1DB954] text-white'
                              : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:text-white'
                          }`}
                        >
                          <p className="text-xs font-bold">320 kbps</p>
                          <p className="text-[10px] opacity-80">High Quality</p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAudioQuality('saver')}
                          className={`px-3 py-2 rounded-lg text-left transition-colors cursor-pointer border ${
                            audioQuality === 'saver'
                              ? 'bg-[#1DB954]/15 border-[#1DB954] text-white'
                              : 'bg-[#181818] border-white/10 text-[#B3B3B3] hover:text-white'
                          }`}
                        >
                          <p className="text-xs font-bold">160 kbps</p>
                          <p className="text-[10px] opacity-80">Data Saver</p>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Sleep Timer */}
                  <div className="pt-3 border-t border-white/10">
                    <div className="flex items-center justify-between mb-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                        <Moon size={14} className="text-[#1DB954]" />
                        Sleep Timer
                      </span>
                      {sleepTimerMode !== 'off' && (
                        <span className="text-[11px] font-mono tabular-nums text-[#1DB954]">
                          {sleepTimerMode === 'end_of_track'
                            ? 'End of Track'
                            : formatDuration(sleepTimerSecondsLeft || 0)}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {SLEEP_OPTIONS.map((opt) => (
                        <button
                          key={opt.mode}
                          type="button"
                          onClick={() => setSleepTimer(opt.mode)}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                            sleepTimerMode === opt.mode
                              ? 'bg-[#1DB954] text-black font-bold'
                              : 'bg-[#181818] text-white hover:bg-[#323232]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Equalizer & Auto-Play Radio */}
                  <div className="pt-3 border-t border-white/10 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setIsEqualizerOpen(true);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#181818] hover:bg-[#323232] text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Sliders size={14} className="text-[#1DB954]" />
                        Equalizer Presets
                      </span>
                      <span className="text-[11px] text-[#B3B3B3]">{eqLabel}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAutoPlayRadio(!autoPlayRadio)}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg bg-[#181818] hover:bg-[#323232] text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Radio size={14} className={autoPlayRadio ? 'text-[#1DB954]' : 'text-[#7A7A7A]'} />
                        Endless Auto-Play Radio
                      </span>
                      <span className={`text-[11px] font-bold ${autoPlayRadio ? 'text-[#1DB954]' : 'text-[#7A7A7A]'}`}>
                        {autoPlayRadio ? 'On' : 'Off'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Vertically Scrollable Official Spotify Now Playing Content */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto smooth-scroll-surface px-5 sm:px-8 pb-16 pb-safe"
        >
          <div className="max-w-lg mx-auto space-y-6">
            {/* TOP SECTION: Artwork, Live Lyric Ticker, Title, Seekbar, Transport, Utilities */}
            <section className="flex flex-col items-center pt-1">
                                          {/* Large Rounded Album Artwork */}
              <div className="w-full max-w-[330px] sm:max-w-[360px] aspect-square rounded-xl overflow-hidden mb-5 relative select-none">
                <div
                  id="ps-seek-badge"
                  style={{ display: 'none' }}
                  className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
                >
                  <span className="px-4 py-2 rounded-full bg-black/75 text-white text-sm font-bold tracking-wide">
                    +10s
                  </span>
                </div>
                <div
                  className="absolute inset-y-0 left-0 w-1/2 z-10"
                  onClick={() => {
                    const w = window as any;
                    const n = Date.now();
                    const d = n - (w.__psTapT || 0);
                                        const getNow = () => {
                      const s = document.querySelector(
                        'input[aria-label="Seek track position"]'
                      ) as HTMLInputElement | null;
                      const v = s ? Number(s.value) : 0;
                      return v > 0 ? v : youtubeIframeController.getCurrentTime();
                    };

                    if (w.__psTapSide === 'L' && d < 850) {
                      w.__psTapT = n;
                      if (!w.__psTapAcc) {
                        w.__psTapBase = getNow();
                      }
                      w.__psTapAcc = (w.__psTapAcc || 0) - 10;
                      const target = Math.max(0, (w.__psTapBase || 0) + w.__psTapAcc);
                      seekTo(target);
                      const b = document.getElementById('ps-seek-badge');
                      if (b) {
                        b.style.display = 'flex';
                        b.firstElementChild!.textContent = w.__psTapAcc + 's';
                        clearTimeout(w.__psTapTimer);
                        w.__psTapTimer = setTimeout(() => {
                          b.style.display = 'none';
                          w.__psTapAcc = 0;
                          w.__psTapSide = '';
                        }, 850);
                      }
                    } else {
                      w.__psTapSide = 'L';
                      w.__psTapT = n;
                      w.__psTapAcc = 0;
                      w.__psTapBase = getNow();
                    }
                  }}
                />
                <div
                  className="absolute inset-y-0 right-0 w-1/2 z-10"
                  onClick={() => {
                                        const w = window as any;
                    const n = Date.now();
                    const d = n - (w.__psTapT || 0);
                    const getNow = () => {
                      const s = document.querySelector(
                        'input[aria-label="Seek track position"]'
                      ) as HTMLInputElement | null;
                      const v = s ? Number(s.value) : 0;
                      return v > 0 ? v : youtubeIframeController.getCurrentTime();
                    };

                    if (w.__psTapSide === 'R' && d < 850) {
                      w.__psTapT = n;
                      if (!w.__psTapAcc) {
                        w.__psTapBase = getNow();
                      }
                      w.__psTapAcc = (w.__psTapAcc || 0) + 10;
                      const target = Math.max(0, (w.__psTapBase || 0) + w.__psTapAcc);
                      seekTo(target);
                      const b = document.getElementById('ps-seek-badge');
                      if (b) {
                        b.style.display = 'flex';
                        b.firstElementChild!.textContent = '+' + w.__psTapAcc + 's';
                        clearTimeout(w.__psTapTimer);
                        w.__psTapTimer = setTimeout(() => {
                          b.style.display = 'none';
                          w.__psTapAcc = 0;
                          w.__psTapSide = '';
                        }, 850);
                      }
                    } else {
                      w.__psTapSide = 'R';
                      w.__psTapT = n;
                      w.__psTapAcc = 0;
                      w.__psTapBase = getNow();
                    }
                  }}
                />
                <MediaArtwork
                  src={currentTrack.image}
                  alt={currentTrack.title}
                  className="w-full h-full rounded-xl"
                  iconSize={76}
                />
              </div>



              {/* Live Single-Line Lyric Ticker Above Song Title (only subscribes when open) */}
              {isNowPlayingOpen ? (
                <NowPlayingLiveLyricTicker
                  lyricsData={lyricsData}
                  loadingLyrics={loadingLyrics}
                  onOpenFullLyrics={() => setFullLyricsOpen(true)}
                />
              ) : (
                <div className="w-full min-h-[26px] mb-2" />
              )}

              {/* Title + Multi-Artist Tap Trigger + Like/Download/Playlist Actions */}
              <div className="w-full flex items-center justify-between gap-3 mb-4">
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-white truncate tracking-tight">
                    {currentTrack.title}
                  </h2>
                  <button
                    type="button"
                    onClick={handleArtistAreaTap}
                    className="text-sm sm:text-base font-medium text-white/80 hover:text-white hover:underline truncate block max-w-full text-left mt-0.5 cursor-pointer"
                  >
                    {currentTrack.artistText}
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isDownloading(currentTrack.id)}
                    onClick={async () => {
                      const res = await downloadTrackForOffline(currentTrack);
                      showToast(res.message);
                    }}
                    aria-label={
                      isDownloaded(currentTrack.id)
                        ? 'Downloaded offline'
                        : 'Download MP3 for offline playback'
                    }
                    className={`p-2 rounded-full active:scale-95 transition-all cursor-pointer ${
                      isDownloaded(currentTrack.id)
                        ? 'text-[#1DB954]'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {isDownloading(currentTrack.id) ? (
                      <Loader2 size={20} className="animate-spin text-[#1DB954]" />
                    ) : isDownloaded(currentTrack.id) ? (
                      <CheckCircle2 size={20} />
                    ) : (
                      <Download size={20} />
                    )}
                  </button>

                  {/* Official Spotify-style Like / Save (+ / ✓) */}
                  <button
                    type="button"
                    onClick={() => toggleLike(currentTrack)}
                    aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                    className={`w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
                      liked
                        ? 'bg-[#1DB954] text-black'
                        : 'border-2 border-white/60 text-white hover:border-white'
                    }`}
                  >
                    {liked ? <Check size={18} strokeWidth={3} /> : <Plus size={18} strokeWidth={2.5} />}
                  </button>

                  <button
                    type="button"
                    onClick={() => onRequestAddToPlaylist(currentTrack)}
                    aria-label="Add to playlist"
                    title="Add to playlist"
                    className="p-2 rounded-full text-white/75 hover:text-white active:scale-95 transition-all cursor-pointer"
                  >
                    <Heart size={19} fill={liked ? '#1DB954' : 'none'} className={liked ? 'text-[#1DB954]' : ''} />
                  </button>
                </div>
              </div>

              {/* Isolated Scrubbable Seek Bar (subscribes to progress only when overlay is open) */}
              {isNowPlayingOpen ? (
                <NowPlayingSeekBar onSeekTo={seekTo} />
              ) : (
                <div className="w-full mb-4 h-9" />
              )}

              {/* Transport Controls: Shuffle / Prev / Play-Pause / Next / Repeat */}
              <div className="w-full flex items-center justify-between max-w-sm mb-5">
                <button
                  type="button"
                  onClick={toggleShuffle}
                  aria-label="Toggle smart shuffle"
                  className={`p-2.5 active:scale-95 transition-transform cursor-pointer ${
                    isShuffled ? 'text-[#1DB954]' : 'text-white/75 hover:text-white'
                  }`}
                >
                  <Shuffle size={20} />
                </button>
                <button
                  type="button"
                  onClick={playPrevious}
                  aria-label="Previous"
                  className="p-2.5 text-white hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                >
                  <SkipBack size={24} fill="currentColor" />
                </button>
                <button
                  type="button"
                  onClick={togglePlayPause}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="w-16 h-16 rounded-full bg-white hover:scale-105 active:scale-95 text-black flex items-center justify-center shadow-2xl transition-transform cursor-pointer"
                >
                  {isLoadingAudio ? (
                    <Loader2 size={28} className="animate-spin" />
                  ) : isPlaying ? (
                    <Pause size={28} fill="currentColor" />
                  ) : (
                    <Play size={28} fill="currentColor" className="ml-1" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={playNext}
                  aria-label="Next"
                  className="p-2.5 text-white hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                >
                  <SkipForward size={24} fill="currentColor" />
                </button>
                <button
                  type="button"
                  onClick={cycleRepeatMode}
                  aria-label={`Repeat mode: ${repeatMode}`}
                  className={`relative p-2.5 active:scale-95 transition-transform cursor-pointer ${
                    repeatMode !== 'off' ? 'text-[#1DB954]' : 'text-white/75 hover:text-white'
                  }`}
                >
                  <Repeat size={20} />
                  {repeatMode === 'one' && (
                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#1DB954] text-black text-[10px] font-extrabold flex items-center justify-center leading-none">
                      1
                    </span>
                  )}
                </button>
              </div>

              {/* Bottom Controls Row: Speed, Quality, EQ, Timer, Share & Queue */}
              <div className="w-full flex items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const idx = SPEED_OPTIONS.indexOf(playbackSpeed);
                      setPlaybackSpeed(SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length]);
                    }}
                    className="px-2.5 py-1.5 rounded-full bg-white/10 hover:bg-white/15 active:scale-95 text-[11px] font-mono font-semibold text-white transition-all cursor-pointer"
                    title="Cycle playback speed"
                  >
                    {playbackSpeed}x
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setAudioQuality(
                        audioQuality === 'hires'
                          ? 'high'
                          : audioQuality === 'high'
                          ? 'saver'
                          : 'hires'
                      )
                    }
                    className={`px-2.5 py-1.5 rounded-full active:scale-95 text-[11px] font-mono font-bold transition-all cursor-pointer ${
                      audioQuality === 'hires'
                        ? 'bg-[#1DB954]/20 border border-[#1DB954]/50 text-[#1DB954]'
                        : 'bg-white/10 hover:bg-white/15 text-white'
                    }`}
                    title="Cycle Audio Quality (Hi-Res Studio / 320k / 160k)"
                  >
                    {audioQuality === 'hires'
                      ? 'HI-RES'
                      : audioQuality === 'high'
                      ? '320k'
                      : '160k'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsEqualizerOpen(true)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-semibold active:scale-95 transition-all cursor-pointer ${
                      eqEnabled && eqPreset !== 'normal'
                        ? 'bg-[#1DB954]/20 text-[#1DB954]'
                        : 'bg-white/10 hover:bg-white/15 text-white'
                    }`}
                  >
                    <Sliders size={12} />
                    <span>EQ</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleShare(false)}
                    aria-label="Share track"
                    title="Share"
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer"
                  >
                    <Share2 size={16} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsQueueDrawerOpen(true)}
                    aria-label="Open Queue"
                    title="Queue"
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 text-white flex items-center justify-center transition-all cursor-pointer"
                  >
                    <ListMusic size={17} />
                  </button>
                </div>
              </div>
            </section>

            {/* SCROLL SECTION 1: Live "Lyrics preview" Colored Card */}
            {isNowPlayingOpen && (
              <NowPlayingLyricsPreviewCard
                trackTitle={currentTrack.title}
                lyricsData={lyricsData}
                loadingLyrics={loadingLyrics}
                cardColor={palette.cardColor}
                onOpenFullLyrics={() => setFullLyricsOpen(true)}
              />
            )}

            {/* SCROLL SECTION 2: "About the artist" Card */}
            <section
              onClick={() => navigateToArtist(aboutArtistRef)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') navigateToArtist(aboutArtistRef);
              }}
              className="rounded-2xl bg-[#181818] border border-white/10 overflow-hidden shadow-xl shadow-black/50 hover:bg-[#202020] active:scale-[0.99] transition-all cursor-pointer"
            >
              {/* Artist Cover Banner */}
              <div className="relative h-52 w-full overflow-hidden">
                <MediaArtwork
                  src={aboutArtistRef.image}
                  alt={aboutArtistRef.name}
                  variant="artist"
                  className="w-full h-full rounded-none"
                  iconSize={54}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#181818] via-black/25 to-black/45" />
                <div className="absolute top-4 left-4 right-4 flex items-center justify-between">
                  <span className="text-xs font-extrabold text-white drop-shadow">
                    About the artist
                  </span>
                  {primaryArtistProfile?.isVerified !== false && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/65 text-[11px] font-semibold text-white">
                      <BadgeCheck size={13} className="text-[#3D91F4]" />
                      <span>Verified</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Artist Details + Follow Toggle + Bio */}
              <div className="p-5 pt-3 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-lg font-extrabold text-white truncate">
                      {aboutArtistRef.name}
                    </h3>
                    {loadingArtistCard ? (
                      <div className="h-3.5 w-32 rounded shimmer mt-1.5" />
                    ) : (
                      <p className="text-xs text-[#B3B3B3] font-mono tabular-nums mt-0.5">
                        {primaryArtistProfile?.followerCount
                          ? `${formatCount(primaryArtistProfile.followerCount)} monthly listeners`
                          : primaryArtistProfile?.dominantLanguage
                          ? `${primaryArtistProfile.dominantLanguage} Artist`
                          : 'Verified Artist'}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFollowArtist(aboutArtistRef);
                    }}
                    className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold border active:scale-95 transition-all cursor-pointer shrink-0 ${
                      followingPrimaryArtist
                        ? 'border-[#1DB954] bg-[#1DB954]/15 text-[#1DB954]'
                        : 'border-white/30 text-white hover:border-white'
                    }`}
                  >
                    {followingPrimaryArtist ? <UserCheck size={13} /> : <UserPlus size={13} />}
                    <span>{followingPrimaryArtist ? 'Following' : 'Follow'}</span>
                  </button>
                </div>

                {loadingArtistCard ? (
                  <div className="space-y-2">
                    <div className="h-3 w-full rounded shimmer" />
                    <div className="h-3 w-5/6 rounded shimmer" />
                  </div>
                ) : (
                  <p className="text-xs sm:text-sm text-[#B3B3B3] line-clamp-3 leading-relaxed">
                    {primaryArtistProfile?.bio
                      ? primaryArtistProfile.bio
                      : `Explore ${aboutArtistRef.name}’s complete discography, top hits, albums, and related artists right inside SonicWave.`}
                  </p>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>

      {/* Full-Screen Vibrant Color-Matched Interactive Synced Lyrics Modal */}
      <FullScreenLyricsModal
        open={isNowPlayingOpen && fullLyricsOpen}
        track={currentTrack}
        lyricsData={lyricsData}
        loadingLyrics={loadingLyrics}
        backgroundColor={palette.lyricsBgColor}
        isPlaying={isPlaying}
        isLoadingAudio={isLoadingAudio}
        onClose={() => setFullLyricsOpen(false)}
        onSeekTo={seekTo}
        onTogglePlayPause={togglePlayPause}
        onPlayPrevious={playPrevious}
        onPlayNext={playNext}
        onShareLyrics={(lineText) => void handleShare(true, lineText)}
        onArtistTap={handleArtistAreaTap}
      />

      {/* Multi-Artist Spotify-Style Bottom Sheet Picker */}
      <ArtistPickerSheet
        open={isNowPlayingOpen && artistSheetOpen}
        artists={currentTrack.artists}
        trackTitle={currentTrack.title}
        onClose={() => setArtistSheetOpen(false)}
        onSelectArtist={navigateToArtist}
      />
    </>
  );
});
