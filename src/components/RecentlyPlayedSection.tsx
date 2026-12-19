import React, { useEffect, useState } from 'react';
import { History, X, Play } from 'lucide-react';
import {
  getRecentlyPlayed,
  groupRecentlyPlayed,
  RecentlyPlayedItem,
} from '../utils/recentlyPlayed';

interface RecentlyPlayedSectionProps {
  onPlayTrack: (track: any) => void;
}

export const RecentlyPlayedSection: React.FC<RecentlyPlayedSectionProps> = ({
  onPlayTrack,
}) => {
  const [items, setItems] = useState<RecentlyPlayedItem[]>(() =>
    getRecentlyPlayed()
  );
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const sync = () => setItems(getRecentlyPlayed());
    window.addEventListener('sonicwave-recent-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('sonicwave-recent-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  if (items.length === 0) return null;

  const groups = groupRecentlyPlayed(items);

  return (
    <section className="mb-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-3 px-1">
        <div className="flex items-center gap-2">
          <History size={18} className="text-[#1DB954]" />
          <h2 className="text-lg font-bold text-white tracking-tight">
            Recently Played
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="text-xs font-semibold text-[#B3B3B3] hover:text-white cursor-pointer"
        >
          See all
        </button>
      </div>

      {/* Horizontal Row on Home */}
      <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
        {items.slice(0, 12).map(({ track }) => (
          <button
            key={track.id}
            type="button"
            onClick={() => onPlayTrack(track)}
            className="w-28 flex-shrink-0 text-left group cursor-pointer"
          >
            <div className="w-28 h-28 rounded-xl overflow-hidden bg-[#181818] relative mb-1.5">
              <img
                src={track.image}
                alt={track.title}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                <Play size={22} className="text-white fill-white" />
              </div>
            </div>
            <p className="text-xs font-semibold text-white truncate">
              {track.title}
            </p>
            <p className="text-[11px] text-[#A7A7A7] truncate">
              {track.artist}
            </p>
          </button>
        ))}
      </div>

      {/* Full History Modal: Today / Yesterday / Earlier */}
      {showAll && (
        <div className="fixed inset-0 z-50 bg-[#0A0A0A] flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <h3 className="text-base font-bold text-white">Recently Played</h3>
            <button
              type="button"
              onClick={() => setShowAll(false)}
              className="p-2 rounded-full bg-white/10 text-white cursor-pointer"
            >
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6 pb-24">
            {groups.map((group) => (
              <div key={group.label}>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#1DB954] mb-3">
                  {group.label}
                </h4>
                <div className="space-y-2">
                  {group.items.map(({ track }) => (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => {
                        onPlayTrack(track);
                      }}
                      className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-white/5 text-left cursor-pointer"
                    >
                      <img
                        src={track.image}
                        alt={track.title}
                        className="w-12 h-12 rounded-lg object-cover flex-shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-white truncate">
                          {track.title}
                        </p>
                        <p className="text-xs text-[#A7A7A7] truncate">
                          {track.artist}
                        </p>
                      </div>
                      <Play size={16} className="text-[#A7A7A7] flex-shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

