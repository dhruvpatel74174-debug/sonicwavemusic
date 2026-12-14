import React from 'react';
import {
  Download,
  Heart,
  Home,
  Library,
  ListMusic,
  PlusSquare,
  Search,
  Upload,
} from 'lucide-react';
import { AppView } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { BrandMark, MediaArtwork } from './MediaArtwork';

interface SidebarProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenCreatePlaylist: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentView,
  onNavigate,
  onOpenCreatePlaylist,
}) => {
  const { guest } = useGuest();
  if (!guest) return null;

  const isNavActive = (type: AppView['type']) => currentView.type === type;

  return (
    <aside className="hidden md:flex flex-col w-[248px] shrink-0 bg-[#000000] border-r border-white/[0.06] h-full select-none">
      {/* Brand Lockup */}
      <div className="px-5 pt-5 pb-4">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'home' })}
          className="flex items-center gap-2.5 text-left cursor-pointer group"
        >
          <BrandMark size={30} />
          <span className="text-lg font-extrabold tracking-tight text-white font-[var(--font-display)]">
            SonicWave
          </span>
        </button>
      </div>

      {/* Primary Navigation */}
      <nav aria-label="Primary" className="px-3 space-y-1">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'home' })}
          className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
            isNavActive('home')
              ? 'bg-[#282828] text-white'
              : 'text-[#B3B3B3] hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          <Home size={20} strokeWidth={isNavActive('home') ? 2.4 : 2} />
          <span>Home</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'search' })}
          className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
            isNavActive('search')
              ? 'bg-[#282828] text-white'
              : 'text-[#B3B3B3] hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          <Search size={20} strokeWidth={isNavActive('search') ? 2.4 : 2} />
          <span>Search</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'library' })}
          className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
            isNavActive('library')
              ? 'bg-[#282828] text-white'
              : 'text-[#B3B3B3] hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          <Library size={20} strokeWidth={isNavActive('library') ? 2.4 : 2} />
          <span>Your Library</span>
        </button>
      </nav>

      {/* Library Tools & Actions */}
      <div className="px-3 mt-5 pt-4 border-t border-white/[0.08] space-y-1">
        <button
          type="button"
          onClick={() => onNavigate({ type: 'import' })}
          className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
            isNavActive('import')
              ? 'bg-[#282828] text-white'
              : 'text-[#B3B3B3] hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          <Download size={19} />
          <span>Import Playlist</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'upload' })}
          className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
            isNavActive('upload')
              ? 'bg-[#282828] text-white'
              : 'text-[#B3B3B3] hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          <Upload size={19} />
          <span>Upload MP3</span>
        </button>

        <button
          type="button"
          onClick={onOpenCreatePlaylist}
          className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-md text-sm font-semibold text-[#B3B3B3] hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer"
        >
          <PlusSquare size={19} />
          <span>Create Playlist</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'liked' })}
          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
            isNavActive('liked')
              ? 'bg-[#282828] text-white'
              : 'text-[#B3B3B3] hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          <span className="flex items-center gap-3.5 min-w-0">
            <span className="w-5 h-5 rounded-[3px] bg-gradient-to-br from-[#450af5] to-[#c4efd9] flex items-center justify-center shrink-0">
              <Heart size={11} fill="#ffffff" className="text-white" />
            </span>
            <span className="truncate">Liked Songs</span>
          </span>
          {guest.likedSongs.length > 0 && (
            <span className="text-xs font-mono tabular-nums text-[#B3B3B3]">
              {guest.likedSongs.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ type: 'library', tab: 'downloads' })}
          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-md text-sm font-semibold transition-colors cursor-pointer ${
            currentView.type === 'library' && currentView.tab === 'downloads'
              ? 'bg-[#282828] text-white'
              : 'text-[#B3B3B3] hover:text-white hover:bg-white/[0.05]'
          }`}
        >
          <span className="flex items-center gap-3.5 min-w-0">
            <span className="w-5 h-5 rounded-[3px] bg-[#1DB954]/20 text-[#1DB954] flex items-center justify-center shrink-0">
              <Download size={12} />
            </span>
            <span className="truncate">Downloads (Offline)</span>
          </span>
          {guest.downloadedTracks.length > 0 && (
            <span className="text-xs font-mono tabular-nums text-[#1DB954]">
              {guest.downloadedTracks.length}
            </span>
          )}
        </button>
      </div>

      {/* User Playlists Scroll Area */}
      <div className="flex-1 min-h-0 mt-4 pt-3 border-t border-white/[0.08] px-3 pb-4 overflow-y-auto">
        <p className="px-3 text-[11px] font-semibold text-[#7A7A7A] mb-2">
          Playlists ({guest.playlists.length})
        </p>

        {guest.playlists.length === 0 ? (
          <p className="px-3 text-xs text-[#7A7A7A] leading-relaxed">
            Create or import a playlist to see it pinned here.
          </p>
        ) : (
          <div className="space-y-0.5">
            {guest.playlists.map((pl) => {
              const active =
                currentView.type === 'playlist' && currentView.playlistId === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onNavigate({ type: 'playlist', playlistId: pl.id })}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#282828] text-white'
                      : 'text-[#B3B3B3] hover:text-white hover:bg-white/[0.05]'
                  }`}
                >
                  {pl.coverImage ? (
                    <MediaArtwork
                      src={pl.coverImage}
                      alt={pl.name}
                      className="w-8 h-8 rounded-sm"
                      iconSize={14}
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-sm bg-[#181818] flex items-center justify-center shrink-0">
                      <ListMusic size={14} />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold truncate">{pl.name}</p>
                    <p className="text-[11px] text-[#7A7A7A] font-mono tabular-nums">
                      {pl.tracks.length} tracks
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
