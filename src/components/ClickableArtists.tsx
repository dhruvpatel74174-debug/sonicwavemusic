import React from 'react';
import { ArtistRef } from '../types/music';

interface ClickableArtistsProps {
  artists: ArtistRef[];
  onSelectArtist: (artist: ArtistRef) => void;
  className?: string;
  linkClassName?: string;
  maxCount?: number;
}

export const ClickableArtists: React.FC<ClickableArtistsProps> = ({
  artists,
  onSelectArtist,
  className = 'text-xs text-[#B3B3B3]',
  linkClassName = 'hover:text-white hover:underline transition-colors',
  maxCount = 3,
}) => {
  const shown = artists.slice(0, maxCount);

  return (
    <span className={`truncate block ${className}`}>
      {shown.map((artist, index) => (
        <React.Fragment key={`${artist.id}-${index}`}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectArtist(artist);
            }}
            className={`inline text-left cursor-pointer focus-visible:underline ${linkClassName}`}
          >
            {artist.name}
          </button>
          {index < shown.length - 1 && <span aria-hidden="true">, </span>}
        </React.Fragment>
      ))}
    </span>
  );
};
