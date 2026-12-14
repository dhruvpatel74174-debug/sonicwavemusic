import React, { useCallback, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock3,
  Heart,
  ListMusic,
  Play,
  Search,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { ArtistRef, Track, UserPlaylist } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import { formatDuration, pickGradientColor } from '../utils/format';
import { useDragReorder } from '../hooks/useDragReorder';
import { MediaArtwork } from '../components/MediaArtwork';
import { TrackRow } from '../components/TrackRow';

interface PlaylistDetailViewProps {
  mode: 'liked' | 'playlist';
  playlistId?: string;
  onBack: () => void;
  onSelectArtist: (artist: ArtistRef) => void;
  onRequestAddToPlaylist: (track: Track) => void;
  onDeleted?: () => void;
}

interface PlaylistTrackItemProps {
  track: Track;
  index: number;
  trackList: Track[];
  canReorder: boolean;
  isDragging: boolean;
  setRowRef: (index: number) => (el: HTMLElement | null) => void;
  getHandleProps: (index: number) => React.HTMLAttributes<HTMLDivElement>;
  onSelectArtist: (artist: ArtistRef) => void;
  onRequestAddToPlaylist: (track: Track) => void;
  onRemoveTrack: (track: Track) => void;
  removeLabel: string;
}

/**
 * Memoized playlist row wrapper with stable callbacks so shuffling and edge auto-scroll dragging
 * never re-create row components across 100+ tracks.
 */
const PlaylistTrackItem: React.FC<PlaylistTrackItemProps> = React.memo(
  ({
    track,
    index,
    trackList,
    canReorder,
    isDragging,
    setRowRef,
    getHandleProps,
    onSelectArtist,
    onRequestAddToPlaylist,
    onRemoveTrack,
    removeLabel,
  }) => {
    const rowRefCallback = useMemo(() => setRowRef(index), [setRowRef, index]);
    const dragHandleProps = useMemo(
      () => (canReorder ? getHandleProps(index) : undefined),
      [canReorder, getHandleProps, index]
    );
    const handleRemove = useCallback(() => {
      onRemoveTrack(track);
    }, [onRemoveTrack, track]);

    return (
      <div ref={rowRefCallback}>
        <TrackRow
          track={track}
          index={index}
          trackList={trackList}
          onSelectArtist={onSelectArtist}
          onRequestAddToPlaylist={onRequestAddToPlaylist}
          dragHandleProps={dragHandleProps}
          isDragging={isDragging}
          onRemove={handleRemove}
          removeLabel={removeLabel}
        />
      </div>
    );
  }
);

export const PlaylistDetailView: React.FC<PlaylistDetailViewProps> = React.memo(({
  mode,
  playlistId,
  onBack,
  onSelectArtist,
  onRequestAddToPlaylist,
  onDeleted,
}) => {
  const {
    guest,
    removeTrackFromPlaylist,
    reorderPlaylistTracks,
    reorderLikedSongs,
    deletePlaylist,
    toggleLike,
  } = useGuest();
  const { playTrackList } = usePlayer();
  const [filterQuery, setFilterQuery] = useState('');

  const playlist: UserPlaylist | undefined =
    guest && mode === 'playlist' ? guest.playlists.find((p) => p.id === playlistId) : undefined;
  const tracks: Track[] = guest ? (mode === 'liked' ? guest.likedSongs : playlist?.tracks || []) : [];

  const filteredTracks = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artistText.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q)
    );
  }, [tracks, filterQuery]);

  const canReorder = filterQuery.trim() === '' && tracks.length > 1;
  const activePlaylistId = playlist?.id;

  const handleReorder = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (mode === 'liked') {
        reorderLikedSongs(fromIndex, toIndex);
      } else if (activePlaylistId) {
        reorderPlaylistTracks(activePlaylistId, fromIndex, toIndex);
      }
    },
    [mode, activePlaylistId, reorderLikedSongs, reorderPlaylistTracks]
  );

  const playlistDrag = useDragReorder({
    itemCount: filteredTracks.length,
    disabled: !canReorder,
    onReorder: handleReorder,
  });

  const handleRemoveTrack = useCallback(
    (track: Track) => {
      if (mode === 'liked') {
        toggleLike(track);
      } else if (activePlaylistId) {
        removeTrackFromPlaylist(activePlaylistId, track.id);
      }
    },
    [mode, activePlaylistId, toggleLike, removeTrackFromPlaylist]
  );

  const handlePlayAll = useCallback(() => {
    playTrackList(filteredTracks, 0, false);
  }, [playTrackList, filteredTracks]);

  const handleShufflePlay = useCallback(() => {
    playTrackList(filteredTracks, 0, true);
  }, [playTrackList, filteredTracks]);

  const totalDuration = useMemo(
    () => tracks.reduce((acc, t) => acc + (t.duration || 0), 0),
    [tracks]
  );

  if (!guest) return null;

  if (mode === 'playlist' && !playlist) {
    return (
      <div className="p-8 text-center">
        <p className="text-sm text-[#B3B3B3] mb-4">This playlist no longer exists.</p>
        <button
          type="button"
          onClick={onBack}
          className="px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-sm font-semibold text-white cursor-pointer"
        >
          Go back
        </button>
      </div>
    );
  }

  const title = mode === 'liked' ? 'Liked Songs' : playlist!.name;
  const description =
    mode === 'liked'
      ? `Saved tracks for ${guest.guestId}`
      : playlist!.description || (playlist!.source === 'imported' ? 'Imported Playlist' : 'Custom Playlist');
  const coverImage = mode === 'playlist' ? playlist!.coverImage || tracks[0]?.image : undefined;
  const accent = mode === 'liked' ? '#46269e' : pickGradientColor(title);
  const removeLabel = mode === 'liked' ? 'Remove from Liked Songs' : 'Remove from playlist';

  return (
    <div className="min-h-full pb-12">
      <div
        className="px-4 sm:px-6 lg:px-8 pt-4 pb-8"
        style={{ background: `linear-gradient(180deg, ${accent} 0%, #121212 100%)` }}
      >
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-black/40 hover:bg-black/65 text-xs font-semibold text-white mb-6 transition-colors cursor-pointer"
        >
          <ArrowLeft size={16} />
          <span>Back</span>
        </button>

        <div className="flex flex-col sm:flex-row sm:items-end gap-6">
          {mode === 'liked' ? (
            <div className="w-40 h-40 sm:w-48 sm:h-48 rounded-lg bg-gradient-to-br from-[#450af5] to-[#c4efd9] flex items-center justify-center shadow-2xl shadow-black/60 shrink-0">
              <Heart size={64} fill="#ffffff" className="text-white" />
            </div>
          ) : coverImage ? (
            <MediaArtwork
              src={coverImage}
              alt={title}
              variant="playlist"
              className="w-40 h-40 sm:w-48 sm:h-48 rounded-lg shadow-2xl shadow-black/60"
              iconSize={54}
            />
          ) : (
            <div className="w-40 h-40 sm:w-48 sm:h-48 rounded-lg bg-[#282828] flex items-center justify-center text-[#B3B3B3] shadow-2xl shadow-black/60 shrink-0">
              <ListMusic size={60} strokeWidth={1.5} />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white/80 mb-2">
              {mode === 'liked' ? 'Collection' : 'Playlist'}
            </p>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
              {title}
            </h1>
            <p className="text-sm text-white/80 mt-2">{description}</p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/75 mt-3 font-mono tabular-nums">
              <span>{guest.guestId}</span>
              <span aria-hidden="true">·</span>
              <span>
                {tracks.length} {tracks.length === 1 ? 'song' : 'songs'}
              </span>
              {totalDuration > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatDuration(totalDuration)}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Controls + Search Filter */}
      <div className="px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={filteredTracks.length === 0}
            onClick={handlePlayAll}
            className="inline-flex items-center gap-2.5 px-7 py-3 rounded-full bg-[#1DB954] hover:bg-[#1ED760] disabled:opacity-50 text-black text-sm font-bold cursor-pointer"
          >
            <Play size={18} fill="currentColor" />
            <span>Play All</span>
          </button>
          <button
            type="button"
            disabled={filteredTracks.length === 0}
            onClick={handleShufflePlay}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            <Shuffle size={16} />
            <span>Shuffle</span>
          </button>
          {mode === 'playlist' && playlist && (
            <button
              type="button"
              onClick={() => {
                deletePlaylist(playlist.id);
                onDeleted?.();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white/5 hover:bg-red-500/20 text-xs font-semibold text-[#B3B3B3] hover:text-red-400 transition-colors cursor-pointer"
            >
              <Trash2 size={14} />
              <span>Delete</span>
            </button>
          )}
        </div>

        {tracks.length > 0 && (
          <div className="relative w-full sm:w-64">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[#B3B3B3] pointer-events-none"
            />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter in playlist..."
              className="w-full pl-9 pr-3 py-2 rounded-md bg-[#242424] text-xs text-white placeholder-[#B3B3B3] border border-transparent focus:border-white/25 focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Tracklist */}
      <div className="px-4 sm:px-6 lg:px-8">
        {filteredTracks.length > 0 ? (
          <>
            <div className="grid grid-cols-[28px_minmax(0,1.6fr)_minmax(0,1fr)_auto] md:grid-cols-[32px_minmax(0,2fr)_minmax(0,1.1fr)_90px] gap-3 px-3 pb-2 mb-2 border-b border-white/10 text-xs font-medium text-[#B3B3B3]">
              <span className="text-center">#</span>
              <span>Title</span>
              <span className="hidden sm:block">Album</span>
              <span className="flex justify-end pr-8">
                <Clock3 size={14} />
              </span>
            </div>
            <div className="space-y-0.5">
              {filteredTracks.map((track, idx) => (
                <PlaylistTrackItem
                  key={track.id}
                  track={track}
                  index={idx}
                  trackList={filteredTracks}
                  canReorder={canReorder}
                  isDragging={playlistDrag.activeDragIndex === idx}
                  setRowRef={playlistDrag.setRowRef}
                  getHandleProps={playlistDrag.getHandleProps}
                  onSelectArtist={onSelectArtist}
                  onRequestAddToPlaylist={onRequestAddToPlaylist}
                  onRemoveTrack={handleRemoveTrack}
                  removeLabel={removeLabel}
                />
              ))}
            </div>
          </>
        ) : (
          <div className="bg-[#181818] rounded-xl p-10 text-center max-w-md mx-auto mt-6">
            <p className="text-sm font-semibold text-white mb-1">
              {tracks.length === 0 ? 'This playlist is empty' : 'No matching tracks'}
            </p>
            <p className="text-xs text-[#B3B3B3]">
              {tracks.length === 0
                ? 'Browse Home or Search and add tracks using the menu or heart icon.'
                : 'Try clearing your filter text.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
});
