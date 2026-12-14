import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  GripHorizontal,
  Heart,
  ListPlus,
  ListStart,
  Loader2,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { ArtistRef, Track } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import { formatCount, formatDuration } from '../utils/format';
import { ClickableArtists } from './ClickableArtists';
import { MediaArtwork } from './MediaArtwork';

interface TrackRowProps {
  track: Track;
  index: number;
  trackList: Track[];
  onSelectArtist: (artist: ArtistRef) => void;
  onRequestAddToPlaylist: (track: Track) => void;
  showAlbum?: boolean;
  showPlayCount?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
  isDragging?: boolean;
}

export const TrackRow: React.FC<TrackRowProps> = React.memo(({
  track,
  index,
  trackList,
  onSelectArtist,
  onRequestAddToPlaylist,
  showAlbum = true,
  showPlayCount = false,
  onRemove,
  removeLabel = 'Remove',
  dragHandleProps,
  isDragging = false,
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
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  const handleRowPlay = () => {
    if (isActive) {
      togglePlayPause();
    } else {
      playTrack(track, trackList);
    }
  };

  const handleDownload = async (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const res = await downloadTrackForOffline(track);
    showToast(res.message);
  };

  return (
    <div
      onClick={handleRowPlay}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') handleRowPlay();
      }}
      className={`perf-row group grid items-center gap-3 px-3 py-2 rounded-md cursor-pointer select-none ${
        showAlbum
          ? dragHandleProps
            ? 'grid-cols-[28px_minmax(0,1.6fr)_minmax(0,1fr)_auto] md:grid-cols-[32px_minmax(0,2fr)_minmax(0,1.1fr)_172px]'
            : 'grid-cols-[28px_minmax(0,1.6fr)_minmax(0,1fr)_auto] md:grid-cols-[32px_minmax(0,2fr)_minmax(0,1.1fr)_136px]'
          : 'grid-cols-[28px_minmax(0,1fr)_auto]'
      } ${
        isDragging
          ? 'bg-[#282828] shadow-2xl shadow-black/75 ring-1 ring-white/15'
          : isActive
          ? 'bg-white/[0.08] transition-colors duration-150'
          : 'hover:bg-white/[0.07] transition-colors duration-150'
      }`}
    >
      {/* Index / Equalizer / Play Trigger */}
      <div className="flex items-center justify-center w-7 h-7 text-sm font-mono tabular-nums text-[#B3B3B3]">
        <span className={`${isActive && isPlaying ? 'hidden' : 'group-hover:hidden'} ${isActive ? 'text-[#1DB954]' : ''}`}>
          {index + 1}
        </span>
        {isActive && isPlaying && (
          <div className="flex items-end gap-[2px] h-3.5 group-hover:hidden" aria-label="Playing">
            <span className="w-[3px] h-full bg-[#1DB954] rounded-xs eq-bar" style={{ animationDelay: '0ms' }} />
            <span className="w-[3px] h-full bg-[#1DB954] rounded-xs eq-bar" style={{ animationDelay: '180ms' }} />
            <span className="w-[3px] h-full bg-[#1DB954] rounded-xs eq-bar" style={{ animationDelay: '340ms' }} />
          </div>
        )}
        <span className="hidden group-hover:flex items-center justify-center text-white">
          {isActive && isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
        </span>
      </div>

      {/* Artwork + Title + Clickable Artists */}
      <div className="flex items-center gap-3 min-w-0">
        <MediaArtwork
          src={track.image}
          alt={track.title}
          variant="track"
          className="w-10 h-10 rounded-sm"
          iconSize={18}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <p
              className={`text-sm font-medium truncate leading-snug ${
                isActive ? 'text-[#1DB954]' : 'text-white'
              }`}
            >
              {track.title}
            </p>
            {!track.isLocal && (track.qualityLabel || track.audioUrl) && (
              <span
                className={`hidden xs:inline-flex items-center px-1.5 py-[1px] rounded-[3px] text-[9px] font-bold tracking-wide uppercase shrink-0 border ${
                  (track.qualityLabel || '320kbps') === '320kbps'
                    ? 'bg-[#1DB954]/12 text-[#1DB954] border-[#1DB954]/25'
                    : 'bg-white/[0.07] text-[#B3B3B3] border-white/10'
                }`}
              >
                {track.qualityLabel || '320kbps'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            {track.explicit && (
              <span
                className="inline-flex items-center justify-center w-3.5 h-3.5 text-[9px] font-bold bg-white/20 text-[#B3B3B3] rounded-[2px] shrink-0"
                title="Explicit"
              >
                E
              </span>
            )}
            <ClickableArtists
              artists={track.artists}
              onSelectArtist={onSelectArtist}
              className="text-xs text-[#B3B3B3] truncate"
            />
            {track.localizedSubtitle && (
              <span
                className={`text-[11px] text-[#1DB954]/85 truncate shrink-0 max-w-[48%] ${
                  showAlbum ? 'sm:hidden' : ''
                }`}
              >
                · {track.localizedSubtitle}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Album / Localized Movie Subtitle or PlayCount column */}
      {showAlbum && (
        <div className="hidden sm:block min-w-0 text-xs text-[#B3B3B3] truncate">
          {track.localizedSubtitle ? (
            <span className="truncate text-[#E0E0E0]">{track.localizedSubtitle}</span>
          ) : showPlayCount && track.playCount && track.playCount > 0 ? (
            <span className="font-mono tabular-nums">{formatCount(track.playCount)} plays</span>
          ) : (
            <span className="truncate">{track.album}</span>
          )}
        </div>
      )}

      {/* Actions + Duration */}
      <div className="flex items-center justify-end gap-0.5 sm:gap-1.5">
        <button
          type="button"
          onClick={(e) => void handleDownload(e)}
          disabled={downloading}
          aria-label={downloaded ? 'Downloaded for offline playback' : 'Download MP3 & save offline'}
          title={downloaded ? 'Saved offline (click to re-download MP3)' : 'Download MP3 & save offline'}
          className={`p-2 rounded-full transition-colors cursor-pointer ${
            downloaded
              ? 'text-[#1DB954]'
              : 'text-[#B3B3B3] opacity-75 sm:opacity-0 sm:group-hover:opacity-100 hover:text-white'
          }`}
        >
          {downloading ? (
            <Loader2 size={15} className="animate-spin text-[#1DB954]" />
          ) : downloaded ? (
            <CheckCircle2 size={15} />
          ) : (
            <Download size={15} />
          )}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleLike(track);
          }}
          aria-label={liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
          className={`p-2 rounded-full transition-colors cursor-pointer ${
            liked
              ? 'text-[#1DB954]'
              : 'text-[#B3B3B3] opacity-75 sm:opacity-0 sm:group-hover:opacity-100 hover:text-white'
          }`}
        >
          <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
        </button>

        <span className="text-xs font-mono tabular-nums text-[#B3B3B3] w-10 text-right hidden xs:inline-block sm:inline-block">
          {formatDuration(track.duration)}
        </span>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((prev) => !prev);
            }}
            aria-label="Track options"
            className="p-2 rounded-full text-[#B3B3B3] hover:text-white transition-colors cursor-pointer"
          >
            <MoreVertical size={16} />
          </button>

          {menuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-0 top-full mt-1 w-52 bg-[#282828] border border-white/10 rounded-lg shadow-2xl py-1.5 z-40"
            >
              <button
                type="button"
                onClick={() => {
                  playNextTrack(track);
                  setMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium text-white hover:bg-white/10 text-left cursor-pointer"
              >
                <ListStart size={15} className="text-[#1DB954]" />
                Play Next
              </button>
              <button
                type="button"
                onClick={() => {
                  addToQueue(track);
                  setMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium text-white hover:bg-white/10 text-left cursor-pointer"
              >
                <ListPlus size={15} />
                Add to Queue
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void handleDownload();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium text-white hover:bg-white/10 text-left cursor-pointer"
              >
                {downloaded ? (
                  <CheckCircle2 size={15} className="text-[#1DB954]" />
                ) : (
                  <Download size={15} />
                )}
                {downloaded ? 'Download Again (Saved Offline)' : 'Download MP3 (Offline)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onRequestAddToPlaylist(track);
                  setMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium text-white hover:bg-white/10 text-left cursor-pointer border-t border-white/10 mt-1 pt-2"
              >
                <Plus size={15} />
                Add to playlist
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleLike(track);
                  setMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium text-white hover:bg-white/10 text-left cursor-pointer"
              >
                <Heart size={15} fill={liked ? '#1DB954' : 'none'} className={liked ? 'text-[#1DB954]' : ''} />
                {liked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              </button>
              {onRemove && (
                <button
                  type="button"
                  onClick={() => {
                    onRemove();
                    setMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium text-red-400 hover:bg-white/10 text-left cursor-pointer border-t border-white/10 mt-1 pt-2"
                >
                  <Trash2 size={15} />
                  {removeLabel}
                </button>
              )}
            </div>
          )}
        </div>

        {dragHandleProps && (
          <div
            {...dragHandleProps}
            role="button"
            tabIndex={-1}
            aria-label={`Drag to reorder ${track.title}`}
            title="Drag to reorder"
            className={`p-2 rounded-md touch-none cursor-grab active:cursor-grabbing transition-colors ${
              isDragging
                ? 'text-white bg-white/10'
                : 'text-[#8A8A8A] hover:text-white hover:bg-white/10'
            }`}
          >
            <GripHorizontal size={17} />
          </div>
        )}
      </div>
    </div>
  );
});
