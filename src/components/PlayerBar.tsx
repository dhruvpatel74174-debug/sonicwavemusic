import React from 'react';
import {
  Download,
  Heart,
  Home,
  Library,
  ListMusic,
  Loader2,
  Maximize2,
  Moon,
  Pause,
  Play,
  Plus,
  Repeat,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AppView, ArtistRef, Track } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer, usePlayerProgress } from '../context/PlayerContext';
import { formatDuration } from '../utils/format';
import { ClickableArtists } from './ClickableArtists';
import { MediaArtwork } from './MediaArtwork';

interface PlayerBarProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onSelectArtist: (artist: ArtistRef) => void;
  onRequestAddToPlaylist: (track: Track) => void;
}

const DesktopSeekBar: React.FC<{
  hasTrack: boolean;
  onSeekTo: (time: number) => void;
}> = React.memo(({ hasTrack, onSeekTo }) => {
  const { currentTime, duration } = usePlayerProgress();
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="flex items-center gap-2.5 w-full">
      <span className="text-[11px] font-mono tabular-nums text-[#B3B3B3] w-10 text-right">
        {formatDuration(currentTime)}
      </span>

      <div className="group relative flex-1 h-4 flex items-center">
        <div className="w-full h-1 bg-white/20 rounded-full overflow-hidden">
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
          disabled={!hasTrack}
          onChange={(e) => onSeekTo(Number(e.target.value))}
          aria-label="Seek track position"
          className="spotify-range absolute inset-0 w-full h-full"
        />
      </div>

      <span className="text-[11px] font-mono tabular-nums text-[#B3B3B3] w-10">
        {formatDuration(duration)}
      </span>
    </div>
  );
});

const MobileThinProgressBar: React.FC = React.memo(() => {
  const { currentTime, duration } = usePlayerProgress();
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="h-[2px] w-full bg-white/15">
      <div className="h-full bg-[#1DB954]" style={{ width: `${progressPct}%` }} />
    </div>
  );
});

export const PlayerBar: React.FC<PlayerBarProps> = React.memo(({
  currentView,
  onNavigate,
  onSelectArtist,
  onRequestAddToPlaylist,
}) => {
  const { isLiked, toggleLike } = useGuest();
  const {
    currentTrack,
    userQueue,
    upNext,
    isPlaying,
    isLoadingAudio,
    audioError,
    volume,
    isMuted,
    isShuffled,
    repeatMode,
    sleepTimerMode,
    sleepTimerSecondsLeft,
    eqPreset,
    eqEnabled,
    isQueueDrawerOpen,
    setIsQueueDrawerOpen,
    setIsNowPlayingOpen,
    setIsEqualizerOpen,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeatMode,
  } = usePlayer();

  const volumePct = isMuted ? 0 : Math.round(volume * 100);
  const liked = currentTrack ? isLiked(currentTrack.id) : false;
  const upcomingCount = userQueue.length + upNext.length;
  const hasSleepTimer = sleepTimerMode !== 'off';
  const eqActive = eqEnabled && eqPreset !== 'normal';

  const mobileTabs: Array<{
    type: AppView['type'];
    label: string;
    icon: React.FC<{ size?: number; strokeWidth?: number }>;
  }> = [
    { type: 'home', label: 'Home', icon: Home },
    { type: 'search', label: 'Search', icon: Search },
    { type: 'library', label: 'Library', icon: Library },
    { type: 'import', label: 'Import', icon: Download },
  ];

  return (
    <>
      {/* Desktop Fixed Bottom Player Bar */}
      <footer className="hidden md:grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] items-center gap-4 h-[84px] px-4 bg-[#000000] border-t border-white/[0.08] shrink-0 select-none z-40">
        {/* Left: Active Track Info + Clickable Artists */}
        <div className="flex items-center gap-3 min-w-0">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={() => setIsNowPlayingOpen(true)}
                aria-label="Open Now Playing view"
                className="relative group shrink-0 cursor-pointer"
              >
                <MediaArtwork
                  src={currentTrack.image}
                  alt={currentTrack.title}
                  className="w-14 h-14 rounded-md"
                  iconSize={22}
                />
              </button>

              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setIsNowPlayingOpen(true)}
                  className="text-sm font-semibold text-white hover:underline truncate block text-left max-w-full cursor-pointer"
                >
                  {currentTrack.title}
                </button>
                <ClickableArtists
                  artists={currentTrack.artists}
                  onSelectArtist={onSelectArtist}
                  className="text-xs text-[#B3B3B3] mt-0.5"
                />
                {audioError && (
                  <p className="text-[10px] text-amber-400 truncate mt-0.5">{audioError}</p>
                )}
              </div>

              <button
                type="button"
                onClick={() => toggleLike(currentTrack)}
                aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                className={`p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
                  liked ? 'text-[#1DB954]' : 'text-[#B3B3B3] hover:text-white'
                }`}
              >
                <Heart size={17} fill={liked ? 'currentColor' : 'none'} />
              </button>

              <button
                type="button"
                onClick={() => onRequestAddToPlaylist(currentTrack)}
                aria-label="Add to playlist"
                className="p-2 rounded-full text-[#B3B3B3] hover:text-white transition-colors cursor-pointer shrink-0"
              >
                <Plus size={17} />
              </button>
            </>
          ) : (
            <div className="flex items-center gap-3 text-[#7A7A7A]">
              <div className="w-14 h-14 rounded-md bg-[#181818] flex items-center justify-center">
                <ListMusic size={20} />
              </div>
              <div>
                <p className="text-xs font-semibold text-[#B3B3B3]">Ready to play</p>
                <p className="text-[11px] text-[#7A7A7A]">Pick any song to start listening</p>
              </div>
            </div>
          )}
        </div>

        {/* Center: Playback Controls + Seekbar */}
        <div className="flex flex-col items-center justify-center max-w-xl w-full mx-auto">
          <div className="flex items-center gap-4 mb-1.5">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label={isShuffled ? 'Disable shuffle' : 'Enable smart shuffle'}
              title="Smart Shuffle (shuffles remaining tracks)"
              className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                isShuffled ? 'text-[#1DB954]' : 'text-[#B3B3B3] hover:text-white'
              }`}
            >
              <Shuffle size={16} />
            </button>

            <button
              type="button"
              disabled={!currentTrack}
              onClick={playPrevious}
              aria-label="Previous track"
              className="p-1.5 text-[#B3B3B3] hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipBack size={19} fill="currentColor" />
            </button>

            <button
              type="button"
              disabled={!currentTrack}
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 rounded-full bg-white hover:scale-105 active:scale-95 disabled:opacity-40 text-black flex items-center justify-center transition-transform cursor-pointer"
            >
              {isLoadingAudio ? (
                <Loader2 size={17} className="animate-spin" />
              ) : isPlaying ? (
                <Pause size={18} fill="currentColor" />
              ) : (
                <Play size={18} fill="currentColor" className="ml-0.5" />
              )}
            </button>

            <button
              type="button"
              disabled={!currentTrack}
              onClick={playNext}
              aria-label="Next track"
              className="p-1.5 text-[#B3B3B3] hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <SkipForward size={19} fill="currentColor" />
            </button>

            <button
              type="button"
              onClick={cycleRepeatMode}
              aria-label={`Repeat mode: ${repeatMode}`}
              title={`Repeat: ${repeatMode === 'off' ? 'Off' : repeatMode === 'all' ? 'All' : 'One'}`}
              className={`relative p-1.5 rounded-full transition-colors cursor-pointer ${
                repeatMode !== 'off' ? 'text-[#1DB954]' : 'text-[#B3B3B3] hover:text-white'
              }`}
            >
              <Repeat size={16} />
              {repeatMode === 'one' && (
                <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#1DB954] text-black text-[9px] font-extrabold flex items-center justify-center leading-none">
                  1
                </span>
              )}
            </button>
          </div>

          <DesktopSeekBar hasTrack={Boolean(currentTrack)} onSeekTo={seekTo} />
        </div>

        {/* Right: Sleep Timer indicator, Equalizer, Queue Drawer, Expand, Volume */}
        <div className="flex items-center justify-end gap-1.5">
          {hasSleepTimer && (
            <button
              type="button"
              onClick={() => setIsNowPlayingOpen(true)}
              title="Sleep Timer active"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1DB954]/15 text-[#1DB954] text-[11px] font-mono tabular-nums cursor-pointer"
            >
              <Moon size={12} />
              <span>
                {sleepTimerMode === 'end_of_track'
                  ? 'Track end'
                  : formatDuration(sleepTimerSecondsLeft || 0)}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsEqualizerOpen(true)}
            aria-label="Open Equalizer"
            title="Equalizer"
            className={`p-2 rounded-full transition-colors cursor-pointer ${
              eqActive ? 'text-[#1DB954]' : 'text-[#B3B3B3] hover:text-white'
            }`}
          >
            <Sliders size={16} />
          </button>

          <button
            type="button"
            onClick={() => setIsQueueDrawerOpen(!isQueueDrawerOpen)}
            aria-label="Open Queue"
            title="Queue"
            className={`relative p-2 rounded-full transition-colors cursor-pointer ${
              isQueueDrawerOpen ? 'text-[#1DB954]' : 'text-[#B3B3B3] hover:text-white'
            }`}
          >
            <ListMusic size={18} />
            {upcomingCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#282828] border border-white/15 text-[9px] font-mono tabular-nums text-white flex items-center justify-center">
                {upcomingCount > 99 ? '99+' : upcomingCount}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={!currentTrack}
            onClick={() => setIsNowPlayingOpen(true)}
            aria-label="Expand Now Playing"
            title="Full-screen Now Playing & Lyrics"
            className="p-2 rounded-full text-[#B3B3B3] hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
          >
            <Maximize2 size={16} />
          </button>

          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
            className="p-2 rounded-full text-[#B3B3B3] hover:text-white transition-colors cursor-pointer"
          >
            {isMuted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>

          <div className="group relative w-24 h-4 flex items-center">
            <div className="w-full h-1 bg-white/20 rounded-full overflow-hidden">
              <div
                className="h-full bg-white group-hover:bg-[#1DB954] transition-colors"
                style={{ width: `${volumePct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Volume"
              className="spotify-range absolute inset-0 w-full h-full"
            />
          </div>
        </div>
      </footer>

      {/* Mobile Sticky Mini-Player + Bottom Navigation Bar */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40">
        {currentTrack && (
          <div className="mx-2 mb-1.5 rounded-xl bg-[#242424] border border-white/10 shadow-2xl overflow-hidden transition-transform active:scale-[0.985]">
            <div
              onClick={() => setIsNowPlayingOpen(true)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setIsNowPlayingOpen(true);
              }}
              aria-label={`Open Now Playing for ${currentTrack.title}`}
              className="flex items-center justify-between gap-2 px-2.5 py-2 cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <MediaArtwork
                  src={currentTrack.image}
                  alt={currentTrack.title}
                  className="w-10 h-10 rounded-md shrink-0"
                  iconSize={18}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white truncate">
                    {currentTrack.title}
                  </p>
                  <p className="text-[11px] text-[#B3B3B3] truncate">
                    {currentTrack.artistText}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsQueueDrawerOpen(true);
                  }}
                  aria-label="Open Queue"
                  className={`min-w-[40px] min-h-[40px] flex items-center justify-center active:scale-95 transition-transform ${
                    isQueueDrawerOpen ? 'text-[#1DB954]' : 'text-[#B3B3B3]'
                  }`}
                >
                  <ListMusic size={18} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleLike(currentTrack);
                  }}
                  aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                  className={`min-w-[40px] min-h-[40px] flex items-center justify-center active:scale-95 transition-transform ${
                    liked ? 'text-[#1DB954]' : 'text-[#B3B3B3]'
                  }`}
                >
                  <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePlayPause();
                  }}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center text-white active:scale-95 transition-transform"
                >
                  {isLoadingAudio ? (
                    <Loader2 size={20} className="animate-spin text-[#1DB954]" />
                  ) : isPlaying ? (
                    <Pause size={21} fill="currentColor" />
                  ) : (
                    <Play size={21} fill="currentColor" className="ml-0.5" />
                  )}
                </button>
              </div>
            </div>

            {/* Isolated thin progress indicator */}
            <MobileThinProgressBar />
          </div>
        )}

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Mobile Navigation"
          className="grid grid-cols-4 items-center bg-[#000000] border-t border-white/10 h-14 pb-safe"
        >
          {mobileTabs.map((tab) => {
            const active = currentView.type === tab.type;
            const Icon = tab.icon;
            return (
              <button
                key={tab.type}
                type="button"
                onClick={() => onNavigate({ type: tab.type } as AppView)}
                className={`flex flex-col items-center justify-center h-full gap-0.5 transition-colors ${
                  active ? 'text-[#1DB954]' : 'text-[#B3B3B3]'
                }`}
              >
                <Icon size={20} strokeWidth={active ? 2.4 : 1.9} />
                <span className="text-[10px] font-medium">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
});
