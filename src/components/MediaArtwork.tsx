import React, { useEffect, useState } from 'react';
import { Disc3, Music2, User } from 'lucide-react';
import { pickGradientColor } from '../utils/format';
import { upgradeToHttpsUrl } from '../utils/security';

interface MediaArtworkProps {
  src?: string;
  alt: string;
  variant?: 'track' | 'artist' | 'album' | 'playlist';
  className?: string;
  iconSize?: number;
}

export const MediaArtwork: React.FC<MediaArtworkProps> = React.memo(({
  src,
  alt,
  variant = 'track',
  className = 'w-12 h-12 rounded-md',
  iconSize = 20,
}) => {
  const safeSrc = upgradeToHttpsUrl(src, true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  if (safeSrc && !failed) {
    return (
      <img
        src={safeSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={`object-cover bg-[#282828] shrink-0 ${className}`}
      />
    );
  }

  const bg = pickGradientColor(alt || variant);
  const Icon = variant === 'artist' ? User : variant === 'album' ? Disc3 : Music2;

  return (
    <div
      aria-label={alt}
      style={{
        background: `linear-gradient(135deg, ${bg} 0%, #181818 100%)`,
      }}
      className={`flex items-center justify-center text-white/75 shrink-0 select-none ${className}`}
    >
      <Icon size={iconSize} strokeWidth={1.75} />
    </div>
  );
});

export const BrandMark: React.FC<{ size?: number; className?: string }> = ({
  size = 32,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 36 36"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <circle cx="18" cy="18" r="18" fill="#1DB954" />
    <path
      d="M9.5 14.2C14.8 12.6 22.1 13.0 26.8 15.8"
      stroke="#000000"
      strokeWidth="2.6"
      strokeLinecap="round"
    />
    <path
      d="M11.2 19.2C15.5 17.9 21.3 18.3 25.1 20.6"
      stroke="#000000"
      strokeWidth="2.3"
      strokeLinecap="round"
    />
    <path
      d="M12.9 24.0C16.2 23.0 20.5 23.3 23.4 25.1"
      stroke="#000000"
      strokeWidth="2.0"
      strokeLinecap="round"
    />
  </svg>
);
