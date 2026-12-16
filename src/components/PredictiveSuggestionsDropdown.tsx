import React from 'react';
import { ArrowUpLeft, Play, Search, User } from 'lucide-react';
import { PredictiveSuggestion } from '../types/music';
import { formatCount } from '../utils/format';
import { MediaArtwork } from './MediaArtwork';

interface PredictiveSuggestionsDropdownProps {
  query: string;
  suggestions: PredictiveSuggestion[];
  loading: boolean;
  onSelectSuggestion: (suggestion: PredictiveSuggestion) => void;
  onFillQuery: (text: string) => void;
}

export const PredictiveSuggestionsDropdown: React.FC<PredictiveSuggestionsDropdownProps> = ({
  query,
  suggestions,
  loading,
  onSelectSuggestion,
  onFillQuery,
}) => {
  if (!query.trim()) return null;
  if (!loading && suggestions.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label="Search suggestions"
      className="absolute left-0 right-0 top-full mt-2 bg-[#1E1E1E] border border-white/15 rounded-xl shadow-2xl shadow-black/90 max-h-[60vh] overflow-y-auto overscroll-contain z-50 animate-view-enter"
    >
      {loading && suggestions.length === 0 ? (
        <div className="p-2.5 space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3 px-2 py-1.5">
              <div className="w-10 h-10 rounded-md shimmer shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3.5 w-2/3 rounded shimmer" />
                <div className="h-2.5 w-1/3 rounded shimmer" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="py-1.5 divide-y divide-white/[0.05]">
          {suggestions.map((item) => (
            <div
              key={item.id}
              role="option"
              aria-selected="false"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSelectSuggestion(item)}
              className="group flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-white/[0.09] active:bg-white/[0.14] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="relative w-10 h-10 shrink-0">
                  <MediaArtwork
                    src={item.image}
                    alt={item.title}
                    variant={item.type === 'artist' ? 'artist' : 'track'}
                    className={`w-10 h-10 ${
                      item.type === 'artist' ? 'rounded-full' : 'rounded-md'
                    }`}
                    iconSize={18}
                  />
                  {item.type === 'song' && (
                    <span className="absolute inset-0 rounded-md bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                      <Play size={14} fill="#1DB954" className="text-[#1DB954] ml-0.5" />
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white truncate leading-snug">
                    {item.title}
                  </p>
                  <div className="flex items-center gap-1.5 text-xs text-[#B3B3B3] truncate mt-0.5">
                    {item.type === 'artist' ? (
                      <span className="inline-flex items-center gap-1 text-[#1DB954] font-medium">
                        <User size={11} />
                        Artist
                      </span>
                    ) : (
                      <>
                        <span className="truncate">{item.subtitle}</span>
                        {item.playCount && item.playCount > 0 ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-[11px] shrink-0">
                              {formatCount(item.playCount)} plays
                            </span>
                          </>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                aria-label={`Search for ${item.title}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onFillQuery(item.queryText);
                }}
                className="p-2 rounded-full text-[#8A8A8A] hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                title="Fill search query"
              >
                <ArrowUpLeft size={15} />
              </button>
            </div>
          ))}

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onFillQuery(query.trim())}
            className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-[#1DB954] hover:bg-white/[0.06] text-left transition-colors cursor-pointer sticky bottom-0 bg-[#1E1E1E]"
          >
            <Search size={14} />
            <span className="truncate">See all results for “{query.trim()}”</span>
          </button>
        </div>
      )}
    </div>
  );
};
