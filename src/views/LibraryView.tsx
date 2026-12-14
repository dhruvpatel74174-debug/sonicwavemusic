import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Heart,
  History,
  ListMusic,
  Play,
  Plus,
  Upload,
  Users,
  WifiOff,
} from 'lucide-react';
import { ArtistRef, Track } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import { MediaArtwork } from '../components/MediaArtwork';
import { TrackRow } from '../components/TrackRow';

type LibraryTab = 'playlists' | 'liked' | 'downloads' | 'artists' | 'uploads' | 'recent';

interface LibraryViewProps {
  initialTab?: LibraryTab;
  onSelectArtist: (artist: ArtistRef) => void;
  onOpenLiked: () => void;
  onOpenPlaylist: (playlistId: string) => void;
  onOpenCreatePlaylist: () => void;
  onOpenImport: () => void;
  onOpenUpload: () => void;
  onRequestAddToPlaylist: (track: Track) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  initialTab = 'playlists',
  onSelectArtist,
  onOpenLiked,
  onOpenPlaylist,
  onOpenCreatePlaylist,
  onOpenImport,
  onOpenUpload,
  onRequestAddToPlaylist,
}) => {
  const { guest, deleteUploadedTrack, removeDownloadedTrack } = useGuest();
  const { playTrackList, showToast } = usePlayer();
  const [activeTab, setActiveTab] = useState<LibraryTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  if (!guest) return null;

  const tabs: Array<{ id: LibraryTab; label: string; count: number }> = [
    { id: 'playlists', label: 'Playlists', count: guest.playlists.length + 1 },
    { id: 'downloads', label: 'Downloads (Offline)', count: guest.downloadedTracks.length },
    { id: 'liked', label: 'Liked Songs', count: guest.likedSongs.length },
    { id: 'artists', label: 'Followed Artists', count: guest.followedArtists.length },
    { id: 'uploads', label: 'Uploaded MP3s', count: guest.uploadedTracks.length },
    { id: 'recent', label: 'Recently Played', count: guest.recentlyPlayed.length },
  ];

  return (
    <div className="min-h-full px-4 sm:px-6 lg:px-8 pt-4 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Your Library
          </h1>
          <p className="text-xs text-[#B3B3B3] mt-0.5 font-mono">
            Isolated to {guest.guestId}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenCreatePlaylist}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus size={15} strokeWidth={2.5} />
            <span>Create Playlist</span>
          </button>
          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#242424] hover:bg-[#2E2E2E] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download size={14} />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#242424] hover:bg-[#2E2E2E] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload size={14} />
            <span>Upload MP3</span>
          </button>
        </div>
      </div>

      {/* Interactive Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2 mb-6">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-white text-black'
                  : 'bg-[#242424] text-white hover:bg-[#2E2E2E]'
              }`}
            >
              {tab.label}
              <span className={`ml-1.5 font-mono tabular-nums ${active ? 'text-black/70' : 'text-[#B3B3B3]'}`}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Playlists Tab */}
      {activeTab === 'playlists' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {/* Liked Songs Card */}
          <button
            type="button"
            onClick={onOpenLiked}
            className="group col-span-2 bg-gradient-to-br from-[#450af5] via-[#5e32d6] to-[#1f4e3d] rounded-lg p-5 text-left flex flex-col justify-between min-h-[210px] hover:brightness-110 transition-all cursor-pointer relative overflow-hidden"
          >
            <div className="line-clamp-3 text-xs text-white/85 leading-relaxed">
              {guest.likedSongs.length > 0
                ? guest.likedSongs
                    .slice(0, 5)
                    .map((s) => `${s.title} · ${s.artistText}`)
                    .join('  •  ')
                : 'Tap the heart on any song to build your Liked Songs collection.'}
            </div>
            <div>
              <h2 className="text-2xl font-extrabold text-white tracking-tight">Liked Songs</h2>
              <p className="text-xs text-white/80 font-mono tabular-nums mt-1">
                {guest.likedSongs.length} {guest.likedSongs.length === 1 ? 'liked song' : 'liked songs'}
              </p>
            </div>
            <span className="w-11 h-11 rounded-full bg-[#1DB954] text-black flex items-center justify-center shadow-xl absolute right-4 bottom-4 opacity-0 group-hover:opacity-100 transition-opacity">
              <Play size={20} fill="currentColor" className="ml-0.5" />
            </span>
          </button>

          {guest.playlists.map((pl) => (
            <button
              key={pl.id}
              type="button"
              onClick={() => onOpenPlaylist(pl.id)}
              className="group bg-[#181818] hover:bg-[#282828] rounded-lg p-3.5 text-left transition-colors cursor-pointer flex flex-col"
            >
              <div className="relative aspect-square w-full mb-3.5 rounded-md overflow-hidden shadow-lg bg-[#242424]">
                {pl.coverImage ? (
                  <MediaArtwork
                    src={pl.coverImage}
                    alt={pl.name}
                    variant="playlist"
                    className="w-full h-full rounded-md"
                    iconSize={36}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[#B3B3B3]">
                    <ListMusic size={42} strokeWidth={1.5} />
                  </div>
                )}
              </div>
              <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
              <p className="text-xs text-[#B3B3B3] mt-0.5 font-mono tabular-nums">
                {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
              </p>
            </button>
          ))}
        </div>
      )}

      {/* Downloads (Offline) Tab */}
      {activeTab === 'downloads' && (
        <div>
          {guest.downloadedTracks.length > 0 ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4 p-4 rounded-xl bg-[#181818] border border-[#1DB954]/25">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center shrink-0">
                    <WifiOff size={18} />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white flex items-center gap-1.5">
                      <span>Downloads (Offline)</span>
                      <CheckCircle2 size={14} className="text-[#1DB954]" />
                    </p>
                    <p className="text-xs text-[#B3B3B3]">
                      Stored in browser IndexedDB under {guest.guestId} · Plays without internet
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => playTrackList(guest.downloadedTracks, 0)}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold cursor-pointer"
                >
                  <Play size={15} fill="currentColor" />
                  <span>Play All Offline</span>
                </button>
              </div>
              <div className="space-y-0.5">
                {guest.downloadedTracks.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    trackList={guest.downloadedTracks}
                    onSelectArtist={onSelectArtist}
                    onRequestAddToPlaylist={onRequestAddToPlaylist}
                    onRemove={() => {
                      removeDownloadedTrack(track.id);
                      showToast(`Removed “${track.title}” from offline downloads`);
                    }}
                    removeLabel="Remove offline copy"
                  />
                ))}
              </div>
            </>
          ) : (
            <div className="bg-[#181818] rounded-xl p-10 text-center max-w-md mx-auto">
              <Download size={32} className="text-[#1DB954] mx-auto mb-3" />
              <h2 className="text-base font-bold text-white mb-1">No Offline Downloads yet</h2>
              <p className="text-xs text-[#B3B3B3] leading-relaxed">
                Tap the Download (↓) icon on any song row, card menu, or Now Playing screen to save
                both an MP3 file to your device and an offline copy here.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Liked Songs Tab */}
      {activeTab === 'liked' && (
        <div>
          {guest.likedSongs.length > 0 ? (
            <>
              <div className="mb-4">
                <button
                  type="button"
                  onClick={() => playTrackList(guest.likedSongs, 0)}
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-sm font-bold cursor-pointer"
                >
                  <Play size={16} fill="currentColor" />
                  <span>Play All Liked</span>
                </button>
              </div>
              <div className="space-y-0.5">
                {guest.likedSongs.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    trackList={guest.likedSongs}
                    onSelectArtist={onSelectArtist}
                    onRequestAddToPlaylist={onRequestAddToPlaylist}
                  />
                ))}
              </div>
            </>
          ) : (
            <div className="bg-[#181818] rounded-xl p-10 text-center max-w-md mx-auto">
              <Heart size={32} className="text-[#1DB954] mx-auto mb-3" />
              <h2 className="text-base font-bold text-white mb-1">No Liked Songs yet</h2>
              <p className="text-xs text-[#B3B3B3]">
                Tap the heart icon on any song across Home, Search, or Artist Profiles to save it here.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Followed Artists Tab */}
      {activeTab === 'artists' && (
        <div>
          {guest.followedArtists.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {guest.followedArtists.map((artist) => (
                <button
                  key={artist.id}
                  type="button"
                  onClick={() => onSelectArtist(artist)}
                  className="group bg-[#181818] hover:bg-[#282828] rounded-lg p-3.5 text-left transition-colors cursor-pointer"
                >
                  <div className="aspect-square w-full mb-3 rounded-full overflow-hidden shadow-lg">
                    <MediaArtwork
                      src={artist.image}
                      alt={artist.name}
                      variant="artist"
                      className="w-full h-full rounded-full"
                      iconSize={34}
                    />
                  </div>
                  <p className="text-sm font-semibold text-white truncate">{artist.name}</p>
                  <p className="text-xs text-[#B3B3B3] mt-0.5">Following</p>
                </button>
              ))}
            </div>
          ) : (
            <div className="bg-[#181818] rounded-xl p-10 text-center max-w-md mx-auto">
              <Users size={32} className="text-[#1DB954] mx-auto mb-3" />
              <h2 className="text-base font-bold text-white mb-1">No Followed Artists yet</h2>
              <p className="text-xs text-[#B3B3B3]">
                Click any artist name anywhere in the app to open their profile and follow them.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Uploaded MP3s Tab */}
      {activeTab === 'uploads' && (
        <div>
          {guest.uploadedTracks.length > 0 ? (
            <div className="space-y-0.5">
              {guest.uploadedTracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  trackList={guest.uploadedTracks}
                  onSelectArtist={onSelectArtist}
                  onRequestAddToPlaylist={onRequestAddToPlaylist}
                  onRemove={() => deleteUploadedTrack(track.id)}
                  removeLabel="Delete local track"
                />
              ))}
            </div>
          ) : (
            <div className="bg-[#181818] rounded-xl p-10 text-center max-w-md mx-auto">
              <Upload size={32} className="text-[#1DB954] mx-auto mb-3" />
              <h2 className="text-base font-bold text-white mb-1">No Uploaded MP3s</h2>
              <p className="text-xs text-[#B3B3B3] mb-4">
                Upload local MP3, WAV, or M4A audio files to stream alongside the online catalog.
              </p>
              <button
                type="button"
                onClick={onOpenUpload}
                className="px-5 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold cursor-pointer"
              >
                Upload MP3 Files
              </button>
            </div>
          )}
        </div>
      )}

      {/* Recently Played Tab */}
      {activeTab === 'recent' && (
        <div>
          {guest.recentlyPlayed.length > 0 ? (
            <div className="space-y-0.5">
              {guest.recentlyPlayed.map((track, idx) => (
                <TrackRow
                  key={`${track.id}-${idx}`}
                  track={track}
                  index={idx}
                  trackList={guest.recentlyPlayed}
                  onSelectArtist={onSelectArtist}
                  onRequestAddToPlaylist={onRequestAddToPlaylist}
                />
              ))}
            </div>
          ) : (
            <div className="bg-[#181818] rounded-xl p-10 text-center max-w-md mx-auto">
              <History size={32} className="text-[#1DB954] mx-auto mb-3" />
              <h2 className="text-base font-bold text-white mb-1">Nothing played yet</h2>
              <p className="text-xs text-[#B3B3B3]">
                Tracks you listen to will appear here automatically.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
