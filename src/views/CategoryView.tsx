import React, { useEffect, useState } from 'react';
import { ArrowLeft, Clock3, Loader2, Play, Shuffle } from 'lucide-react';
import { ArtistRef, Track } from '../types/music';
import { usePlayer } from '../context/PlayerContext';
import { fetchCategoryTracks } from '../services/saavnApi';
import { MediaArtwork } from '../components/MediaArtwork';
import { TrackRow } from '../components/TrackRow';

interface CategoryViewProps {
  title: string;
  subtitle: string;
  query: string;
  accentColor: string;
  initialTracks: Track[];
  onBack: () => void;
  onSelectArtist: (artist: ArtistRef) => void;
  onRequestAddToPlaylist: (track: Track) => void;
}

export const CategoryView: React.FC<CategoryViewProps> = ({
  title,
  subtitle,
  query,
  accentColor,
  initialTracks,
  onBack,
  onSelectArtist,
  onRequestAddToPlaylist,
}) => {
  const { playTrackList } = usePlayer();
  const [tracks, setTracks] = useState<Track[]>(initialTracks);
  const [loadingMore, setLoadingMore] = useState(true);

  useEffect(() => {
    let active = true;
    setLoadingMore(true);
    setTracks(initialTracks);

    fetchCategoryTracks(query, initialTracks, 45)
      .then((fullList) => {
        if (active) setTracks(fullList);
      })
      .finally(() => {
        if (active) setLoadingMore(false);
      });

    return () => {
      active = false;
    };
  }, [query, title]);

  const coverImage = tracks[0]?.image || initialTracks[0]?.image;

  return (
    <div className="min-h-full pb-12">
      {/* Dynamic Gradient Header */}
      <div
        className="px-4 sm:px-6 lg:px-8 pt-4 pb-8"
        style={{
          background: `linear-gradient(180deg, ${accentColor} 0%, #121212 100%)`,
        }}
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
            src={coverImage}
            alt={title}
            variant="playlist"
            className="w-40 h-40 sm:w-48 sm:h-48 rounded-lg shadow-2xl shadow-black/60"
            iconSize={54}
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white/80 mb-2">Curated Collection</p>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
              {title}
            </h1>
            <p className="text-sm text-white/80 mt-2 max-w-2xl">{subtitle}</p>
            <div className="flex items-center gap-2 text-xs text-white/75 mt-3 font-mono tabular-nums">
              <span>{tracks.length} tracks</span>
              {loadingMore && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5 font-sans">
                    <Loader2 size={12} className="animate-spin" />
                    Loading full catalog...
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="px-4 sm:px-6 lg:px-8 py-4 flex items-center gap-3">
        <button
          type="button"
          disabled={tracks.length === 0}
          onClick={() => playTrackList(tracks, 0, false)}
          className="inline-flex items-center gap-2.5 px-7 py-3 rounded-full bg-[#1DB954] hover:bg-[#1ED760] active:scale-[0.98] disabled:opacity-50 text-black text-sm font-bold shadow-lg shadow-[#1DB954]/20 transition-all cursor-pointer"
        >
          <Play size={18} fill="currentColor" />
          <span>Play All</span>
        </button>
        <button
          type="button"
          disabled={tracks.length === 0}
          onClick={() => playTrackList(tracks, 0, true)}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          <Shuffle size={16} />
          <span>Shuffle</span>
        </button>
      </div>

      {/* Tracklist Table */}
      <div className="px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-[28px_minmax(0,1.6fr)_minmax(0,1fr)_auto] md:grid-cols-[32px_minmax(0,2fr)_minmax(0,1.1fr)_90px] gap-3 px-3 pb-2 mb-2 border-b border-white/10 text-xs font-medium text-[#B3B3B3]">
          <span className="text-center">#</span>
          <span>Title</span>
          <span className="hidden sm:block">Album</span>
          <span className="flex justify-end pr-8">
            <Clock3 size={14} />
          </span>
        </div>

        <div className="space-y-0.5">
          {tracks.map((track, idx) => (
            <TrackRow
              key={`${track.id}-${idx}`}
              track={track}
              index={idx}
              trackList={tracks}
              onSelectArtist={onSelectArtist}
              onRequestAddToPlaylist={onRequestAddToPlaylist}
            />
          ))}
        </div>

        {!loadingMore && tracks.length === 0 && (
          <p className="text-sm text-[#B3B3B3] py-12 text-center">
            No tracks found in this category right now.
          </p>
        )}
      </div>
    </div>
  );
};
