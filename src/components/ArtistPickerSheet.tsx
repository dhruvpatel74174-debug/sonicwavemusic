import React, { useRef } from 'react';
import { ChevronRight, UserCheck, UserPlus, X } from 'lucide-react';
import { ArtistRef } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { useSwipeDownToClose } from '../hooks/useSwipeDownToClose';
import { MediaArtwork } from './MediaArtwork';

interface ArtistPickerSheetProps {
  open: boolean;
  artists: ArtistRef[];
  trackTitle: string;
  onClose: () => void;
  onSelectArtist: (artist: ArtistRef) => void;
}

export const ArtistPickerSheet: React.FC<ArtistPickerSheetProps> = React.memo(({
  open,
  artists,
  trackTitle,
  onClose,
  onSelectArtist,
}) => {
  const { isFollowingArtist, toggleFollowArtist } = useGuest();
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  const { touchHandlers, sheetTransformStyle } = useSwipeDownToClose({
    isOpen: open,
    onClose,
    scrollContainerRef: listScrollRef,
  });

  return (
    <div
      className={`fixed inset-0 z-[70] flex items-end justify-center transition-opacity duration-300 ${
        open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      aria-hidden={!open}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/70"
      />

      {/* Spotify-Style GPU-Accelerated Bottom Sheet */}
      <div
        {...touchHandlers}
        style={sheetTransformStyle}
        role="dialog"
        aria-modal="true"
        aria-label="Artists on this track"
        className={`spotify-sheet relative w-full max-w-lg bg-[#1F1F1F] border-t border-white/10 rounded-t-3xl shadow-2xl pb-safe overflow-hidden ${
          open ? 'gpu-sheet-open' : 'gpu-sheet-closed'
        }`}
      >
        {/* Drag handle */}
        <div
          data-sheet-drag-zone="true"
          className="flex justify-center pt-3 pb-1 touch-none"
        >
          <span className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        {/* Header */}
        <div
          data-sheet-drag-zone="true"
          className="flex items-center justify-between px-5 py-3 border-b border-white/10"
        >
          <div className="min-w-0">
            <h3 className="text-base font-bold text-white">Artists</h3>
            <p className="text-xs text-[#B3B3B3] truncate mt-0.5">{trackTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close artist picker"
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer active:scale-95"
          >
            <X size={16} />
          </button>
        </div>

        {/* Artist List */}
        <div
          ref={listScrollRef}
          className="max-h-[58vh] overflow-y-auto smooth-scroll-surface px-3 py-2 divide-y divide-white/[0.05]"
        >
          {artists.map((artist) => {
            const following = isFollowingArtist(artist.id, artist.name);
            return (
              <div
                key={`${artist.id}-${artist.name}`}
                onClick={() => {
                  onClose();
                  onSelectArtist(artist);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onClose();
                    onSelectArtist(artist);
                  }
                }}
                className="flex items-center justify-between gap-3 px-2.5 py-3 rounded-xl hover:bg-white/10 active:scale-[0.98] transition-all cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <MediaArtwork
                    src={artist.image}
                    alt={artist.name}
                    variant="artist"
                    className="w-12 h-12 rounded-full shrink-0 shadow-md"
                    iconSize={22}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">{artist.name}</p>
                    <p className="text-xs text-[#B3B3B3]">Artist</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFollowArtist(artist);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold border transition-all active:scale-95 cursor-pointer ${
                      following
                        ? 'border-[#1DB954] bg-[#1DB954]/15 text-[#1DB954]'
                        : 'border-white/30 text-white hover:border-white'
                    }`}
                  >
                    {following ? <UserCheck size={13} /> : <UserPlus size={13} />}
                    <span>{following ? 'Following' : 'Follow'}</span>
                  </button>
                  <ChevronRight size={16} className="text-[#7A7A7A]" />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
