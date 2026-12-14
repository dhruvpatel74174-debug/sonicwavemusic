import React, { useEffect, useState } from 'react';
import { ArrowLeft, Clock3, Loader2, Play, Shuffle } from 'lucide-react';
import { ArtistRef, Track } from '../types/music';
import { usePlayer } from '../context/PlayerContext';
import { fetchAlbumDetail } from '../services/saavnApi';
import { pickGradientColor } from '../utils/format';
import { ClickableArtists } from '../components/ClickableArtists';
import { MediaArtwork } from '../components/MediaArtwork';
import { TrackRow } from '../components/TrackRow';

interface AlbumViewProps {
  albumId: string;
  albumName: string;
  albumImage?: string;
  onBack: () => void;
  onSelectArtist: (artist: ArtistRef) => void;
  onRequestAddToPlaylist: (track: Track) => void;
}

export const AlbumView: React.FC<AlbumViewProps> = ({
  albumId,
  albumName,
  albumImage,
  onBack,
  onSelectArtist,
  onRequestAddToPlaylist,
}) => {
  const { playTrackList } = usePlayer();
  const [album, setAlbum] = useState<{
    id: string;
    name: string;
    description: string;
    year?: string;
    image: string;
    artists: ArtistRef[];
    tracks: Track[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchAlbumDetail(albumId)
      .then((res) => {
        if (active) setAlbum(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [albumId]);

  const title = album?.name || albumName;
  const cover = album?.image || albumImage;
  const accent = pickGradientColor(title);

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
          <MediaArtwork
            src={cover}
            alt={title}
            variant="album"
            className="w-40 h-40 sm:w-48 sm:h-48 rounded-lg shadow-2xl shadow-black/60"
            iconSize={54}
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white/80 mb-2">Album</p>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
              {title}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-white/80 mt-3">
              {album && album.artists.length > 0 && (
                <ClickableArtists
                  artists={album.artists}
                  onSelectArtist={onSelectArtist}
                  className="text-sm font-semibold text-white inline"
                />
              )}
              {album?.year && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{album.year}</span>
                </>
              )}
              {album && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{album.tracks.length} songs</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="px-4 sm:px-6 lg:px-8 py-4 flex items-center gap-3">
        <button
          type="button"
          disabled={!album || album.tracks.length === 0}
          onClick={() => album && playTrackList(album.tracks, 0, false)}
          className="inline-flex items-center gap-2.5 px-7 py-3 rounded-full bg-[#1DB954] hover:bg-[#1ED760] disabled:opacity-50 text-black text-sm font-bold cursor-pointer"
        >
          <Play size={18} fill="currentColor" />
          <span>Play Album</span>
        </button>
        <button
          type="button"
          disabled={!album || album.tracks.length === 0}
          onClick={() => album && playTrackList(album.tracks, 0, true)}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
        >
          <Shuffle size={16} />
          <span>Shuffle</span>
        </button>
      </div>

      <div className="px-4 sm:px-6 lg:px-8">
        {loading ? (
          <div className="flex items-center justify-center py-16 gap-3 text-[#B3B3B3]">
            <Loader2 size={20} className="animate-spin text-[#1DB954]" />
            <span className="text-sm">Loading album tracks...</span>
          </div>
        ) : album && album.tracks.length > 0 ? (
          <>
            <div className="grid grid-cols-[28px_minmax(0,1.6fr)_minmax(0,1fr)_auto] md:grid-cols-[32px_minmax(0,2fr)_minmax(0,1.1fr)_90px] gap-3 px-3 pb-2 mb-2 border-b border-white/10 text-xs font-medium text-[#B3B3B3]">
              <span className="text-center">#</span>
              <span>Title</span>
              <span className="hidden sm:block">Plays</span>
              <span className="flex justify-end pr-8">
                <Clock3 size={14} />
              </span>
            </div>
            <div className="space-y-0.5">
              {album.tracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  trackList={album.tracks}
                  onSelectArtist={onSelectArtist}
                  onRequestAddToPlaylist={onRequestAddToPlaylist}
                  showPlayCount
                />
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm text-[#B3B3B3] py-12 text-center">
            No playable tracks found in this album.
          </p>
        )}
      </div>
    </div>
  );
};
