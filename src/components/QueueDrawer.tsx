import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GripHorizontal,
  ListMusic,
  Loader2,
  Play,
  Plus,
  Radio,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { ArtistRef, Track } from '../types/music';
import { usePlayer } from '../context/PlayerContext';
import { fetchRelatedTracks } from '../services/saavnApi';
import { formatDuration } from '../utils/format';
import { useDragReorder } from '../hooks/useDragReorder';
import { useSwipeDownToClose } from '../hooks/useSwipeDownToClose';
import { ClickableArtists } from './ClickableArtists';
import { MediaArtwork } from './MediaArtwork';

interface QueueDrawerProps {
  onSelectArtist: (artist: ArtistRef) => void;
}

interface QueueTrackRowProps {
  track: Track;
  index: number;
  isRowDragging: boolean;
  isDraggingAny: boolean;
  setRowRef: (index: number) => (el: HTMLElement | null) => void;
  getHandleProps: (index: number) => React.HTMLAttributes<HTMLDivElement>;
  onJump: (index: number) => void;
  onRemove: (index: number) => void;
  onSelectArtist: (artist: ArtistRef) => void;
}

const QueueTrackRow: React.FC<QueueTrackRowProps> = React.memo(
  ({
    track,
    index,
    isRowDragging,
    isDraggingAny,
    setRowRef,
    getHandleProps,
    onJump,
    onRemove,
    onSelectArtist,
  }) => {
    const rowRefCallback = useMemo(() => setRowRef(index), [setRowRef, index]);
    const handleProps = useMemo(() => getHandleProps(index), [getHandleProps, index]);

    const handleRowClick = useCallback(() => {
      if (!isDraggingAny) onJump(index);
    }, [isDraggingAny, onJump, index]);

    const handleRowKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') onJump(index);
      },
      [onJump, index]
    );

    const handleRemoveClick = useCallback(() => {
      onRemove(index);
    }, [onRemove, index]);

    return (
      <div
        ref={rowRefCallback}
        onClick={handleRowClick}
        role="button"
        tabIndex={0}
        onKeyDown={handleRowKeyDown}
        className={`perf-row group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer select-none ${
          isRowDragging
            ? 'bg-[#282828] shadow-2xl shadow-black/75 ring-1 ring-white/15'
            : 'hover:bg-white/[0.08] transition-colors'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <MediaArtwork
            src={track.image}
            alt={track.title}
            className="w-10 h-10 rounded-sm"
            iconSize={16}
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white truncate">{track.title}</p>
            <ClickableArtists
              artists={track.artists}
              onSelectArtist={onSelectArtist}
              className="text-[11px] text-[#B3B3B3] truncate"
            />
          </div>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={handleRemoveClick}
            aria-label={`Remove ${track.title} from queue`}
            title="Remove"
            className="p-1.5 rounded-md text-[#B3B3B3] hover:text-red-400 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X size={14} />
          </button>
          <div
            {...handleProps}
            role="button"
            tabIndex={-1}
            aria-label={`Drag to reorder ${track.title}`}
            title="Drag to reorder"
            className={`p-2 rounded-md touch-none cursor-grab active:cursor-grabbing transition-colors ${
              isRowDragging
                ? 'text-white bg-white/10'
                : 'text-[#8A8A8A] hover:text-white hover:bg-white/10'
            }`}
          >
            <GripHorizontal size={17} />
          </div>
        </div>
      </div>
    );
  }
);

function buildStableQueueKeys(tracks: Track[]): string[] {
  const seen = new Map<string, number>();
  return tracks.map((t) => {
    const count = seen.get(t.id) || 0;
    seen.set(t.id, count + 1);
    return count === 0 ? t.id : `${t.id}__dup_${count}`;
  });
}

export const QueueDrawer: React.FC<QueueDrawerProps> = React.memo(({ onSelectArtist }) => {
  const {
    currentTrack,
    userQueue,
    upNext,
    isPlaying,
    isFetchingRadio,
    autoPlayRadio,
    setAutoPlayRadio,
    isQueueDrawerOpen,
    setIsQueueDrawerOpen,
    setIsNowPlayingOpen,
    playTrack,
    playTrackList,
    addToQueue,
    reorderUserQueue,
    reorderUpNext,
    removeFromUserQueue,
    removeFromUpNext,
    clearUserQueue,
    jumpToUserQueueIndex,
    jumpToUpNextIndex,
  } = usePlayer();

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [isReordering, setIsReordering] = useState(false);
  const [activeTab, setActiveTab] = useState<'queue' | 'related'>('queue');
  const [relatedTracks, setRelatedTracks] = useState<Track[]>([]);
  const [relatedBackupPool, setRelatedBackupPool] = useState<Track[]>([]);
  const [isLoadingRelated, setIsLoadingRelated] = useState(false);
  const lastFetchedSeedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!currentTrack) {
      setRelatedTracks([]);
      setRelatedBackupPool([]);
      lastFetchedSeedIdRef.current = null;
      return;
    }
    if (!isQueueDrawerOpen && activeTab !== 'related') return;
    if (lastFetchedSeedIdRef.current === currentTrack.id && relatedTracks.length > 0) return;

    let cancelled = false;
    lastFetchedSeedIdRef.current = currentTrack.id;
    setIsLoadingRelated(true);

    // Fetch 25 related tracks: top 12 shown immediately, remaining 13 kept in instant replacement pool
    fetchRelatedTracks(currentTrack, new Set([currentTrack.id]), 25)
      .then((tracks) => {
        if (!cancelled) {
          setRelatedTracks(tracks.slice(0, 12));
          setRelatedBackupPool(tracks.slice(12));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setIsLoadingRelated(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id, isQueueDrawerOpen, activeTab]);

  // Clicking '+' adds the song to Queue AND instantly replaces that slot in Related with a fresh song
  const handleAddRelatedAndReplace = useCallback(
    (track: Track, index: number) => {
      addToQueue(track);

      if (relatedBackupPool.length > 0) {
        const [replacement, ...restPool] = relatedBackupPool;
        setRelatedBackupPool(restPool);
        setRelatedTracks((prev) => {
          const updated = [...prev];
          updated[index] = replacement;
          return updated;
        });

        // Silently top up backup pool when running low
        if (restPool.length <= 2 && currentTrack) {
          const exclude = new Set<string>([
            currentTrack.id,
            ...relatedTracks.map((t) => t.id),
            ...restPool.map((t) => t.id),
            ...userQueue.map((t) => t.id),
          ]);
          void fetchRelatedTracks(currentTrack, exclude, 12)
            .then((more) => {
              if (more.length > 0) {
                setRelatedBackupPool((p) => [...p, ...more]);
              }
            })
            .catch(() => {});
        }
      } else {
        setRelatedTracks((prev) => prev.filter((_, i) => i !== index));
      }
    },
    [addToQueue, currentTrack, relatedBackupPool, relatedTracks, userQueue]
  );

  const userQueueDrag = useDragReorder({
    itemCount: userQueue.length,
    onReorder: reorderUserQueue,
    onDragStateChange: setIsReordering,
    scrollContainerRef,
  });

  const upNextDrag = useDragReorder({
    itemCount: upNext.length,
    onReorder: reorderUpNext,
    onDragStateChange: setIsReordering,
    scrollContainerRef,
  });

  const handleCloseDrawer = useCallback(() => {
    setIsQueueDrawerOpen(false);
  }, [setIsQueueDrawerOpen]);

  const { touchHandlers, sheetTransformStyle } = useSwipeDownToClose({
    isOpen: isQueueDrawerOpen,
    onClose: handleCloseDrawer,
    scrollContainerRef,
    disabled: isReordering,
  });

  const handleArtistClick = useCallback(
    (artist: ArtistRef) => {
      setIsQueueDrawerOpen(false);
      setIsNowPlayingOpen(false);
      onSelectArtist(artist);
    },
    [onSelectArtist, setIsNowPlayingOpen, setIsQueueDrawerOpen]
  );

  const handlePlayAllRelated = useCallback(() => {
    if (relatedTracks.length === 0) return;
    playTrackList(relatedTracks, 0, false);
    setActiveTab('queue');
  }, [playTrackList, relatedTracks]);

  const userQueueKeys = useMemo(() => buildStableQueueKeys(userQueue), [userQueue]);
  const upNextKeys = useMemo(() => buildStableQueueKeys(upNext), [upNext]);

  return (
    <div
      className={`fixed inset-0 z-[60] flex justify-end items-end md:items-stretch transition-opacity duration-200 ${
        isQueueDrawerOpen
          ? 'opacity-100 pointer-events-auto'
          : 'opacity-0 pointer-events-none'
      }`}
      onClick={handleCloseDrawer}
      role="dialog"
      aria-modal="true"
      aria-label="Playback Queue"
      aria-hidden={!isQueueDrawerOpen}
    >
      <div className="absolute inset-0 bg-black/65" />

      <div
        {...touchHandlers}
        style={sheetTransformStyle}
        onClick={(e) => e.stopPropagation()}
        className={`spotify-sheet relative w-full md:w-[410px] h-[84vh] md:h-full bg-[#121212] border-t md:border-t-0 md:border-l border-white/10 rounded-t-3xl md:rounded-none shadow-2xl flex flex-col overflow-hidden pb-safe ${
          isQueueDrawerOpen ? 'gpu-drawer-open' : 'gpu-drawer-closed'
        }`}
      >
        {/* Top Visible Pill Drag Bar */}
        <div
          data-sheet-drag-zone="true"
          className="flex justify-center pt-3 pb-1 shrink-0 touch-none"
        >
          <span className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        {/* Drawer Header */}
        <div
          data-sheet-drag-zone="true"
          className="px-5 pt-2 pb-3 border-b border-white/10 shrink-0 space-y-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ListMusic size={19} className="text-[#1DB954]" />
              <div>
                <h2 className="text-base font-bold text-white tracking-tight leading-tight">
                  {activeTab === 'queue' ? 'Queue' : 'Related Songs'}
                </h2>
                <p className="text-[11px] text-[#8A8A8A]">
                  {activeTab === 'queue'
                    ? 'Drag the = handle to reorder tracks'
                    : currentTrack
                    ? `Tap + to queue & auto-refresh with a new track`
                    : 'Discover similar tracks'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCloseDrawer}
              aria-label="Close queue drawer"
              className="p-2 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          {/* YT Music Style Queue | Related Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#181818] border border-white/[0.06]">
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'queue'
                  ? 'bg-[#282828] text-white shadow-sm'
                  : 'text-[#B3B3B3] hover:text-white'
              }`}
            >
              <ListMusic size={14} className={activeTab === 'queue' ? 'text-[#1DB954]' : ''} />
              <span>Up Next ({userQueue.length + upNext.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('related')}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'related'
                  ? 'bg-[#282828] text-white shadow-sm'
                  : 'text-[#B3B3B3] hover:text-white'
              }`}
            >
              <Sparkles size={14} className={activeTab === 'related' ? 'text-[#1DB954]' : ''} />
              <span>Related</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          ref={scrollContainerRef}
          className="flex-1 px-4 py-4 space-y-6 overflow-y-auto smooth-scroll-surface"
        >
          {activeTab === 'related' ? (
            <section className="space-y-3">
              {currentTrack && relatedTracks.length > 0 && (
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-[#B3B3B3]">
                    Recommended for you
                  </span>
                  <button
                    type="button"
                    onClick={handlePlayAllRelated}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1DB954] text-black text-xs font-bold hover:brightness-105 active:scale-95 transition-all cursor-pointer"
                  >
                    <Play size={12} fill="currentColor" />
                    <span>Play All Related</span>
                  </button>
                </div>
              )}

              {isLoadingRelated ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#1DB954]">
                  <Loader2 size={16} className="animate-spin" />
                  <span>Finding related songs...</span>
                </div>
              ) : relatedTracks.length > 0 ? (
                <div className="space-y-1">
                  {relatedTracks.map((track, idx) => (
                    <div
                      key={track.id}
                      onClick={() => playTrack(track, relatedTracks)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') playTrack(track, relatedTracks);
                      }}
                      className="group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg hover:bg-white/[0.08] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <MediaArtwork
                          src={track.image}
                          alt={track.title}
                          className="w-10 h-10 rounded-sm"
                          iconSize={16}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">
                            {track.title}
                          </p>
                          <ClickableArtists
                            artists={track.artists}
                            onSelectArtist={handleArtistClick}
                            className="text-[11px] text-[#B3B3B3] truncate"
                          />
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => handleAddRelatedAndReplace(track, idx)}
                          title="Add to queue & load next suggestion"
                          aria-label={`Add ${track.title} to queue`}
                          className="p-1.5 rounded-full bg-white/[0.06] text-[#B3B3B3] hover:text-black hover:bg-[#1DB954] active:scale-90 transition-all cursor-pointer"
                        >
                          <Plus size={15} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="px-3 py-6 rounded-lg bg-[#181818]/60 text-xs text-[#7A7A7A] text-center">
                  Play any song to see similar recommendations here.
                </div>
              )}
            </section>
          ) : (
            <>
              {/* Section A: Now Playing */}
              <section>
                <h3 className="px-2 text-xs font-bold text-[#B3B3B3] mb-2">Now Playing</h3>
                {currentTrack ? (
                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[#181818] border border-white/[0.06]">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <MediaArtwork
                        src={currentTrack.image}
                        alt={currentTrack.title}
                        className="w-11 h-11 rounded-sm"
                        iconSize={18}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[#1DB954] truncate">
                          {currentTrack.title}
                        </p>
                        <ClickableArtists
                          artists={currentTrack.artists}
                          onSelectArtist={handleArtistClick}
                          className="text-xs text-[#B3B3B3] truncate mt-0.5"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 pr-1">
                      {isPlaying && (
                        <div className="flex items-end gap-[2px] h-3.5" aria-label="Playing">
                          <span className="w-[3px] h-full bg-[#1DB954] rounded-xs eq-bar" style={{ animationDelay: '0ms' }} />
                          <span className="w-[3px] h-full bg-[#1DB954] rounded-xs eq-bar" style={{ animationDelay: '180ms' }} />
                          <span className="w-[3px] h-full bg-[#1DB954] rounded-xs eq-bar" style={{ animationDelay: '340ms' }} />
                        </div>
                      )}
                      <span className="text-[11px] font-mono tabular-nums text-[#B3B3B3]">
                        {formatDuration(currentTrack.duration)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="px-2 text-xs text-[#7A7A7A]">No track currently playing.</p>
                )}
              </section>

              {/* Section B: Next in Queue (Play Next / Add to Queue) */}
              <section>
                <div className="flex items-center justify-between px-2 mb-2">
                  <h3 className="text-xs font-bold text-white">
                    Next in Queue{' '}
                    <span className="text-[#B3B3B3] font-mono tabular-nums font-normal">
                      ({userQueue.length})
                    </span>
                  </h3>
                  {userQueue.length > 0 && (
                    <button
                      type="button"
                      onClick={clearUserQueue}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B3B3B3] hover:text-white transition-colors cursor-pointer"
                    >
                      <Trash2 size={12} />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                {userQueue.length > 0 ? (
                  <div className="space-y-0.5">
                    {userQueue.map((track, idx) => (
                      <QueueTrackRow
                        key={userQueueKeys[idx]}
                        track={track}
                        index={idx}
                        isRowDragging={userQueueDrag.activeDragIndex === idx}
                        isDraggingAny={userQueueDrag.isDraggingAny}
                        setRowRef={userQueueDrag.setRowRef}
                        getHandleProps={userQueueDrag.getHandleProps}
                        onJump={jumpToUserQueueIndex}
                        onRemove={removeFromUserQueue}
                        onSelectArtist={handleArtistClick}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="px-3 py-3 rounded-lg bg-[#181818]/60 text-xs text-[#7A7A7A]">
                    Tap “+” in the Related tab or use the 3-dots menu to queue songs next.
                  </div>
                )}
              </section>

              {/* Section C: Next Up (Remaining Playlist / Auto-Play) */}
              <section>
                <div className="flex items-center justify-between px-2 mb-2">
                  <h3 className="text-xs font-bold text-white">
                    Next Up{' '}
                    <span className="text-[#B3B3B3] font-mono tabular-nums font-normal">
                      ({upNext.length})
                    </span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setAutoPlayRadio(!autoPlayRadio)}
                    className={`inline-flex items-center gap-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                      autoPlayRadio ? 'text-[#1DB954]' : 'text-[#7A7A7A] hover:text-[#B3B3B3]'
                    }`}
                    title="Automatically queue related tracks when the playlist ends"
                  >
                    <Radio size={13} />
                    <span>Auto-Play {autoPlayRadio ? 'On' : 'Off'}</span>
                  </button>
                </div>

                {isFetchingRadio && (
                  <div className="flex items-center gap-2 px-3 py-3 text-xs text-[#1DB954]">
                    <Loader2 size={14} className="animate-spin" />
                    <span>Loading related radio tracks...</span>
                  </div>
                )}

                {upNext.length > 0 ? (
                  <div className="space-y-0.5">
                    {upNext.map((track, idx) => (
                      <QueueTrackRow
                        key={upNextKeys[idx]}
                        track={track}
                        index={idx}
                        isRowDragging={upNextDrag.activeDragIndex === idx}
                        isDraggingAny={upNextDrag.isDraggingAny}
                        setRowRef={upNextDrag.setRowRef}
                        getHandleProps={upNextDrag.getHandleProps}
                        onJump={jumpToUpNextIndex}
                        onRemove={removeFromUpNext}
                        onSelectArtist={handleArtistClick}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="px-3 py-3 rounded-lg bg-[#181818]/60 text-xs text-[#7A7A7A]">
                    {autoPlayRadio
                      ? 'Endless Auto-Play Radio will automatically queue related tracks when this song finishes.'
                      : 'End of queue. Enable Auto-Play Radio to keep similar music playing.'}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
});
