import React, { useState } from 'react';
import { Check, ListMusic, Plus, X } from 'lucide-react';
import { Track, UserPlaylist } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { sanitizeText } from '../utils/security';
import { MediaArtwork } from './MediaArtwork';

interface CreatePlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onCreated?: (playlist: UserPlaylist) => void;
  initialTrack?: Track | null;
}

export const CreatePlaylistModal: React.FC<CreatePlaylistModalProps> = ({
  open,
  onClose,
  onCreated,
  initialTrack,
}) => {
  const { createPlaylist } = useGuest();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const safeName = sanitizeText(name, 100) || 'My Playlist';
    const safeDesc = sanitizeText(description, 350);
    const playlist = createPlaylist(
      safeName,
      safeDesc,
      initialTrack ? [initialTrack] : [],
      'custom'
    );
    setName('');
    setDescription('');
    onCreated?.(playlist);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#242424] border border-white/10 rounded-xl shadow-2xl p-6"
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-xl font-bold text-white">Create Playlist</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="playlist-name" className="block text-xs font-semibold text-[#B3B3B3] mb-1.5">
              Playlist Name
            </label>
            <input
              id="playlist-name"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Late Night Punjabi, Roadtrip Mix"
              className="w-full px-3.5 py-2.5 rounded-md bg-[#181818] border border-white/15 text-sm text-white placeholder-[#7A7A7A] focus:border-[#1DB954] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="playlist-desc" className="block text-xs font-semibold text-[#B3B3B3] mb-1.5">
              Description (optional)
            </label>
            <textarea
              id="playlist-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Add an optional description..."
              className="w-full px-3.5 py-2.5 rounded-md bg-[#181818] border border-white/15 text-sm text-white placeholder-[#7A7A7A] focus:border-[#1DB954] focus:outline-none resize-none"
            />
          </div>

          {initialTrack && (
            <div className="flex items-center gap-3 p-2.5 rounded-lg bg-[#181818] border border-white/10">
              <MediaArtwork src={initialTrack.image} alt={initialTrack.title} className="w-10 h-10 rounded-sm" />
              <div className="min-w-0">
                <p className="text-xs text-[#B3B3B3]">Will include track</p>
                <p className="text-sm font-medium text-white truncate">{initialTrack.title}</p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-full text-sm font-semibold text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-sm font-bold transition-colors cursor-pointer"
            >
              Create
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface AddToPlaylistModalProps {
  track: Track | null;
  onClose: () => void;
  onOpenCreateWithTrack: (track: Track) => void;
}

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({
  track,
  onClose,
  onOpenCreateWithTrack,
}) => {
  const { guest, addTrackToPlaylist } = useGuest();
  const [addedId, setAddedId] = useState<string | null>(null);

  if (!track || !guest) return null;

  const handleAdd = (playlistId: string) => {
    addTrackToPlaylist(playlistId, track);
    setAddedId(playlistId);
    window.setTimeout(() => {
      setAddedId(null);
      onClose();
    }, 550);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-[#242424] border border-white/10 rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="text-base font-bold text-white">Add to Playlist</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 border-b border-white/10 flex items-center gap-3 bg-[#1C1C1C]">
          <MediaArtwork src={track.image} alt={track.title} className="w-10 h-10 rounded-sm" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-white truncate">{track.title}</p>
            <p className="text-xs text-[#B3B3B3] truncate">{track.artistText}</p>
          </div>
        </div>

        <div className="p-3 max-h-72 overflow-y-auto space-y-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCreateWithTrack(track);
            }}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-white/10 text-left transition-colors cursor-pointer"
          >
            <div className="w-10 h-10 rounded-md bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center shrink-0">
              <Plus size={18} />
            </div>
            <span className="text-sm font-semibold text-white">Create new playlist</span>
          </button>

          {guest.playlists.length === 0 ? (
            <p className="text-xs text-[#B3B3B3] px-3 py-4 text-center">
              No playlists yet. Create one above to save this track.
            </p>
          ) : (
            guest.playlists.map((pl) => {
              const alreadyIn = pl.tracks.some((t) => t.id === track.id);
              const justAdded = addedId === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => handleAdd(pl.id)}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg hover:bg-white/10 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {pl.coverImage ? (
                      <MediaArtwork src={pl.coverImage} alt={pl.name} className="w-10 h-10 rounded-md" />
                    ) : (
                      <div className="w-10 h-10 rounded-md bg-[#181818] text-[#B3B3B3] flex items-center justify-center shrink-0">
                        <ListMusic size={18} />
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate">{pl.name}</p>
                      <p className="text-xs text-[#B3B3B3] font-mono tabular-nums">
                        {pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}
                      </p>
                    </div>
                  </div>
                  {(alreadyIn || justAdded) && (
                    <Check size={16} className="text-[#1DB954] shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
