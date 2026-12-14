import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Heart,
  ListPlus,
  ListStart,
  Loader2,
  MoreVertical,
  Pause,
  Play,
} from 'lucide-react';
import { ArtistRef, Track } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import { ClickableArtists } from './ClickableArtists';
import { MediaArtwork } from './MediaArtwork';

interface TrackCardProps {
  track: Track;
  trackList: Track[];
  onSelectArtist: (artist: ArtistRef) => void;
  badgeText?: string;
}

export const TrackCard: React.FC<TrackCardProps> = React.memo(({
  track,
  trackList,
  onSelectArtist,
  badgeText,
}) => {
  const {
    currentTrack,
    isPlaying,
    playTrack,
    togglePlayPause,
    playNextTrack,
    addToQueue,
    showToast,
  } = usePlayer();
  const { isLiked, toggleLike, isDownloaded, isDownloading, downloadTrackForOffline } = useGuest();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const isActive = currentTrack?.id === track.id;
  const liked = isLiked(track.id);
  const downloaded = isDownloaded(track.id);
  const downloading = isDownloading(track.id);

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

  const handlePlay = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (isActive) {
      togglePlayPause();
    } else {
      playTrack(track, trackList);
    }
  };

  return (
    <div
      onClick={() => handlePlay()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') handlePlay();
      }}
      className="perf-row group relative bg-[#181818] hover:bg-[#282828] active:scale-[0.97] rounded-lg p-3.5 transition-all duration-200 cursor-pointer flex flex-col w-full"
    >
      <div className="relative aspect-square w-full mb-3.5 rounded-md overflow-hidden shadow-lg shadow-black/40">
        <MediaArtwork
          src={track.image}
          alt={track.title}
          variant="track"
          className="w-full h-full rounded-md"
          iconSize={36}
        />

        {/* Quick 3-dots trigger */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMenuOpen((prev) => !prev);
          }}
          aria-label={`More options for ${track.title}`}
          className={`absolute top-2 right-2 w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 text-white flex items-center justify-center transition-opacity cursor-pointer ${
            menuOpen ? 'opacity-100' : 'opacity-80 sm:opacity-0 sm:group-hover:opacity-100'
          }`}
        >
          <MoreVertical size={15} />
        </button>

        {downloaded && (
          <span
            title="Downloaded for offline playback"
            className="absolute top-2 left-2 w-6 h-6 rounded-full bg-black/75 text-[#1DB954] flex items-center justify-center"
          >
            <CheckCircle2 size={14} />
          </span>
        )}

        <button
          type="button"
          onClick={handlePlay}
          aria-label={isActive && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
          className={`absolute right-2.5 bottom-2.5 w-11 h-11 rounded-full bg-[#1DB954] hover:bg-[#1ED760] hover:scale-105 active:scale-95 text-black flex items-center justify-center shadow-xl shadow-black/60 transition-all duration-200 cursor-pointer ${
            isActive && isPlaying
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
          }`}
        >
          {isActive && isPlaying ? (
            <Pause size={20} fill="currentColor" />
          ) : (
            <Play size={20} fill="currentColor" className="ml-0.5" />
          )}
        </button>
      </div>

      {/* Popover menu */}
      {menuOpen && (
        <div
          ref={menuRef}
          onClick={(e) => e.stopPropagation()}
          className="absolute right-3 top-12 w-48 bg-[#282828] border border-white/10 rounded-lg shadow-2xl py-1.5 z-40"
        >
          <button
            type="button"
            onClick={() => {
              playNextTrack(track);
              setMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 text-left cursor-pointer"
          >
            <ListStart size={14} className="text-[#1DB954]" />
            <span>Play Next</span>
          </button>
          <button
            type="button"
            onClick={() => {
              addToQueue(track);
              setMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 text-left cursor-pointer"
          >
            <ListPlus size={14} />
            <span>Add to Queue</span>
          </button>
          <button
            type="button"
            disabled={downloading}
            onClick={async () => {
              setMenuOpen(false);
              const res = await downloadTrackForOffline(track);
              showToast(res.message);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 text-left cursor-pointer"
          >
            {downloading ? (
              <Loader2 size={14} className="animate-spin text-[#1DB954]" />
            ) : downloaded ? (
              <CheckCircle2 size={14} className="text-[#1DB954]" />
            ) : (
              <Download size={14} />
            )}
            <span>{downloaded ? 'Saved Offline' : 'Download MP3'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              toggleLike(track);
              setMenuOpen(false);
            }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 text-left cursor-pointer border-t border-white/10 mt-1 pt-2"
          >
            <Heart size={14} fill={liked ? '#1DB954' : 'none'} className={liked ? 'text-[#1DB954]' : ''} />
            <span>{liked ? 'Unlike' : 'Like Song'}</span>
          </button>
        </div>
      )}

      <p
        className={`text-sm font-semibold truncate mb-1 ${
          isActive ? 'text-[#1DB954]' : 'text-white'
        }`}
        title={track.title}
      >
        {track.title}
      </p>
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <ClickableArtists
          artists={track.artists}
          onSelectArtist={onSelectArtist}
          className="text-xs text-[#B3B3B3] leading-relaxed"
        />
        {badgeText ? (
          <span className="text-[11px] font-mono tabular-nums text-[#B3B3B3] shrink-0">
            {badgeText}
          </span>
        ) : !track.isLocal && (track.qualityLabel || track.audioUrl) ? (
          <span
            className={`text-[9px] font-bold tracking-wide uppercase px-1.5 py-[1px] rounded-[3px] shrink-0 border ${
              (track.qualityLabel || '320kbps') === '320kbps'
                ? 'bg-[#1DB954]/12 text-[#1DB954] border-[#1DB954]/25'
                : 'bg-white/[0.06] text-[#B3B3B3] border-white/10'
            }`}
          >
            {track.qualityLabel || '320kbps'}
          </span>
        ) : null}
      </div>
    </div>
  );
});
