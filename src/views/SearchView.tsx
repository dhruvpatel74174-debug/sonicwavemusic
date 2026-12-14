import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Disc3, Globe, Loader2, Pause, Play, Search as SearchIcon, Sparkles, X } from 'lucide-react';
import {
  AlbumSummary,
  ArtistRef,
  CategorySection,
  LANGUAGE_HUB_OPTIONS,
  LanguageHubData,
  LanguageHubId,
  LanguageVersionGroup,
  PredictiveSuggestion,
  REGION_FILTER_OPTIONS,
  RegionFilter,
  Track,
} from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import {
  fetchLanguageHubFeed,
  fetchLanguageVersions,
  fetchPredictiveSuggestions,
  getGenreBrowseCards,
  searchAlbums,
  searchArtists,
  searchUniversalSongs,
} from '../services/saavnApi';
import { formatCount } from '../utils/format';
import {
  buildSmartQueryPlan,
  computeFuzzyMatchScore,
  detectSearchLanguageIntent,
} from '../utils/fuzzySearch';
import {
  clearRecentSearches,
  loadRecentSearches,
  removeRecentSearch,
  saveRecentSearch,
  subscribeRecentSearches,
} from '../utils/recentSearches';
import { ClickableArtists } from '../components/ClickableArtists';
import { MediaArtwork } from '../components/MediaArtwork';
import { PredictiveSuggestionsDropdown } from '../components/PredictiveSuggestionsDropdown';
import { TrackCard } from '../components/TrackCard';
import { TrackRow } from '../components/TrackRow';

interface SearchViewProps {
  query: string;
  onQueryChange: (q: string) => void;
  onSelectArtist: (artist: ArtistRef) => void;
  onSelectAlbum: (album: AlbumSummary) => void;
  onOpenCategory: (section: CategorySection) => void;
  onRequestAddToPlaylist: (track: Track) => void;
}

type ResultCategoryTab = 'all' | 'songs' | 'albums' | 'artists' | 'versions';

const POPULAR_SEARCHES = [
  'Hukum Hindi',
  'Veezha Veera',
  'Anirudh Ravichander',
  'Operation Mole',
  'Sai Abhyankkar',
  'Aasa Kooda',
  'Karan Aujla',
  'Arijit Singh',
  'Espresso',
  'Kesariya',
];

const REGION_DEFAULT_QUERIES: Record<Exclude<RegionFilter, 'all'>, string> = {
  hindi: 'latest hindi songs 2026',
  punjabi: 'latest punjabi songs 2026',
  south: 'latest tamil telugu malayalam kannada hits',
  english: 'global top hits 2026',
  just_released: 'new releases 2026',
};

const RESULT_CATEGORY_TABS: Array<{ id: ResultCategoryTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'albums', label: 'Albums & Movies' },
  { id: 'artists', label: 'Artists' },
  { id: 'versions', label: 'Language Versions' },
];

export const SearchView: React.FC<SearchViewProps> = ({
  query,
  onQueryChange,
  onSelectArtist,
  onSelectAlbum,
  onOpenCategory,
  onRequestAddToPlaylist,
}) => {
  const { guest } = useGuest();
  const { currentTrack, isPlaying, playTrack, togglePlayPause } = usePlayer();

  const [regionFilter, setRegionFilter] = useState<RegionFilter>('all');
  const [categoryTab, setCategoryTab] = useState<ResultCategoryTab>('all');
  const [songs, setSongs] = useState<Track[]>([]);
  const [artists, setArtists] = useState<ArtistRef[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [languageVersions, setLanguageVersions] = useState<LanguageVersionGroup[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  // Language Hubs inside Search/Browse (shows Top Songs + Language-Specific Albums)
  const [browseHubId, setBrowseHubId] = useState<LanguageHubId>('south');
  const [browseHubCache, setBrowseHubCache] = useState<Partial<Record<LanguageHubId, LanguageHubData>>>({});
  const [loadingBrowseHub, setLoadingBrowseHub] = useState(false);

  // Recent searches persisted per Guest ID
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    loadRecentSearches(guest?.guestId)
  );

  // Live predictive autocomplete state (mobile input)
  const [suggestions, setSuggestions] = useState<PredictiveSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [mobileDropdownOpen, setMobileDropdownOpen] = useState(false);
  const mobileSearchWrapRef = useRef<HTMLDivElement>(null);

  const genreCards = getGenreBrowseCards();
  const queryPlan = useMemo(() => buildSmartQueryPlan(query), [query]);
  const langIntent = useMemo(() => detectSearchLanguageIntent(query), [query]);

  // Keep recent searches synced per Guest ID & across Desktop TopHeader / Mobile SearchView
  useEffect(() => {
    setRecentSearches(loadRecentSearches(guest?.guestId));
    return subscribeRecentSearches(guest?.guestId, (items) => {
      setRecentSearches(items);
    });
  }, [guest?.guestId]);

  // Load Browse Language Hub when Search is empty
  useEffect(() => {
    if (query.trim() || browseHubCache[browseHubId]) {
      setLoadingBrowseHub(false);
      return;
    }
    let cancelled = false;
    setLoadingBrowseHub(true);
    fetchLanguageHubFeed(browseHubId)
      .then((data) => {
        if (!cancelled) {
          setBrowseHubCache((prev) => ({ ...prev, [browseHubId]: data }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingBrowseHub(false);
      });

    return () => {
      cancelled = true;
    };
  }, [browseHubId, query, browseHubCache]);

  // Close mobile autocomplete dropdown on outside tap/click
  useEffect(() => {
    if (!mobileDropdownOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (
        mobileSearchWrapRef.current &&
        !mobileSearchWrapRef.current.contains(e.target as Node)
      ) {
        setMobileDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [mobileDropdownOpen]);

  // Debounced 200ms predictive suggestions while user types in mobile search box
  useEffect(() => {
    const trimmed = query.trim();
    if (!mobileDropdownOpen || trimmed.length < 2) {
      if (trimmed.length < 2) {
        setSuggestions([]);
        setLoadingSuggestions(false);
      }
      return;
    }

    let cancelled = false;
    setLoadingSuggestions(true);

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetchPredictiveSuggestions(trimmed);
        if (!cancelled) {
          setSuggestions(res);
        }
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setLoadingSuggestions(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, mobileDropdownOpen]);

  const handleSelectRegion = (nextRegion: RegionFilter) => {
    setRegionFilter(nextRegion);
    if (!query.trim() && nextRegion !== 'all') {
      onQueryChange(REGION_DEFAULT_QUERIES[nextRegion]);
    }
  };

  // Dual-Primary + Phonetic/Fuzzy + Multi-Language Search (JioSaavn + YouTube Music + iTunes India simultaneously)
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSongs([]);
      setArtists([]);
      setAlbums([]);
      setLanguageVersions([]);
      setLoadingVersions(false);
      setHasSearched(false);
      setLoading(false);
      setCategoryTab('all');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadingVersions(true);
    setLanguageVersions([]);

    const timer = window.setTimeout(async () => {
      // Kick off multi-language versions fetch in parallel without blocking primary results
      fetchLanguageVersions(trimmed)
        .then((groups) => {
          if (!cancelled) {
            setLanguageVersions(groups);
          }
        })
        .catch(() => {
          if (!cancelled) setLanguageVersions([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingVersions(false);
        });

      try {
        const [songRes, artistRes, albumRes] = await Promise.all([
          searchUniversalSongs(trimmed, regionFilter),
          searchArtists(trimmed, 12).catch(() => []),
          searchAlbums(trimmed, 12).catch(() => []),
        ]);
        if (!cancelled) {
          setSongs(songRes);
          setArtists(artistRes);
          setAlbums(albumRes);
          setHasSearched(true);
        }
      } catch {
        if (!cancelled) {
          setHasSearched(true);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, regionFilter]);

  const handlePickSuggestion = (item: PredictiveSuggestion) => {
    setMobileDropdownOpen(false);
    saveRecentSearch(item.title, guest?.guestId);
    if (item.type === 'artist' && item.artist) {
      onQueryChange(item.artist.name);
      onSelectArtist(item.artist);
      return;
    }
    if (item.type === 'song' && item.track) {
      onQueryChange(item.queryText);
      const list = songs.length > 0 ? songs : [item.track];
      playTrack(item.track, list);
      return;
    }
    onQueryChange(item.queryText);
  };

  const handleFillQuery = (text: string) => {
    setMobileDropdownOpen(false);
    saveRecentSearch(text, guest?.guestId);
    onQueryChange(text);
  };

  const handleQuickTermClick = (term: string) => {
    setMobileDropdownOpen(false);
    saveRecentSearch(term, guest?.guestId);
    onQueryChange(term);
  };

  // Determine whether Top Result should spotlight an Artist or the #1 Official Song (phonetic-aware!)
  const topArtistMatch = useMemo(() => {
    const target = queryPlan.primary;
    if (!target || artists.length === 0) return undefined;
    return artists.find((a) => computeFuzzyMatchScore(target, a.name) >= 0.92);
  }, [artists, queryPlan.primary]);

  const topSong = songs[0];
  const topSongTitleSim = topSong
    ? computeFuzzyMatchScore(queryPlan.primary, topSong.title)
    : 0;
  const topIsArtist = Boolean(topArtistMatch) && (!topSong || topSongTitleSim < 0.88);

  const activeBrowseHub = browseHubCache[browseHubId];
  const activeBrowseHubOption =
    LANGUAGE_HUB_OPTIONS.find((h) => h.id === browseHubId) || LANGUAGE_HUB_OPTIONS[0];

  return (
    <div className="min-h-full pb-64 px-4 sm:px-6 lg:px-8 pt-4 pb-12">
      {/* Mobile / Inline Search Bar with Live Predictive Autocomplete Dropdown */}
      <div className="md:hidden sticky top-0 z-30 bg-[#0b0f14] py-2 mb-3" ref={mobileSearchWrapRef}>
        <div className="relative">
          <SearchIcon
            size={18}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#B3B3B3] pointer-events-none"
          />
          <input
            type="search"
            value={query}
            onFocus={() => setMobileDropdownOpen(true)}
            onChange={(e) => {
              onQueryChange(e.target.value);
              setMobileDropdownOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setMobileDropdownOpen(false);
                if (query.trim().length >= 2) {
                  saveRecentSearch(query.trim(), guest?.guestId);
                }
              } else if (e.key === 'Escape') {
                setMobileDropdownOpen(false);
              }
            }}
            placeholder="Search songs, movies, artists..."
            className="w-full pl-11 pr-10 py-3 rounded-full bg-[#242424] text-sm text-white placeholder-[#B3B3B3] border border-transparent focus:border-white/25 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                onQueryChange('');
                setSuggestions([]);
                setMobileDropdownOpen(false);
              }}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          )}

          {mobileDropdownOpen && query.trim().length >= 2 && (
            <PredictiveSuggestionsDropdown
              query={query}
              suggestions={suggestions}
              loading={loadingSuggestions}
              onSelectSuggestion={handlePickSuggestion}
              onFillQuery={handleFillQuery}
            />
          )}
        </div>
      </div>

      {/* Regional & Live Releases Quick-Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 mb-4">
        {REGION_FILTER_OPTIONS.map((opt) => {
          const active = regionFilter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelectRegion(opt.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#1DB954] text-black font-bold'
                  : 'bg-white/[0.09] hover:bg-white/[0.16] text-white'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Instant Result Category Chips when searching (All / Songs / Albums & Movies / Artists / Language Versions) */}
      {query.trim() && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 mb-4">
          {RESULT_CATEGORY_TABS.map((tab) => {
            const active = categoryTab === tab.id;
            const count =
              tab.id === 'songs'
                ? songs.length
                : tab.id === 'artists'
                ? artists.length
                : tab.id === 'albums'
                ? albums.length
                : tab.id === 'versions'
                ? languageVersions.length
                : null;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                  active
                    ? 'bg-white text-black font-bold'
                    : 'bg-[#1F1F1F] hover:bg-[#2A2A2A] text-[#E5E5E5]'
                }`}
              >
                {tab.id === 'versions' && <Globe size={12} className="shrink-0" />}
                <span>{tab.label}</span>
                {(!loading || tab.id === 'versions') && count !== null && count > 0 ? (
                  <span
                    className={`ml-0.5 text-[11px] font-mono tabular-nums ${
                      active ? 'text-black/65' : 'text-[#8A8A8A]'
                    }`}
                  >
                    {count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}

      {/* Language-Smart Intent Indicator (e.g. "Hukum Hindi") */}
      {query.trim() && langIntent.hasExplicitModifier && langIntent.language && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-[#B3B3B3]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1DB954]/12 border border-[#1DB954]/25 text-[#1DB954] font-semibold">
            <Globe size={12} />
            <span>{langIntent.language} Version Prioritized</span>
          </span>
          {languageVersions.length >= 2 && categoryTab !== 'versions' && (
            <button
              type="button"
              onClick={() => setCategoryTab('versions')}
              className="text-xs font-semibold text-white/85 hover:text-[#1DB954] underline underline-offset-2 cursor-pointer"
            >
              Compare {languageVersions.length} language versions
            </button>
          )}
        </div>
      )}

      {/* Smart Phonetic/Fuzzy Correction Hint */}
      {query.trim() && queryPlan.correctedDisplay && (
        <div className="mb-4 flex items-center gap-2 text-xs text-[#B3B3B3]">
          <Sparkles size={13} className="text-[#1DB954] shrink-0" />
          <span>Showing results for</span>
          <button
            type="button"
            onClick={() => onQueryChange(queryPlan.correctedDisplay!)}
            className="font-bold text-white hover:text-[#1DB954] underline underline-offset-2 cursor-pointer"
          >
            “{queryPlan.correctedDisplay}”
          </button>
        </div>
      )}

      {/* Empty Search State: Recent Searches + Popular Quick Searches + Language Hubs + Browse All */}
      {!query.trim() && (
        <div className="space-y-9 animate-view-enter">
          {/* Persisted Recent Searches (Per Guest ID) */}
          {recentSearches.length > 0 && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-lg font-bold text-white tracking-tight">Recent Searches</h2>
                <button
                  type="button"
                  onClick={() => clearRecentSearches(guest?.guestId)}
                  className="text-xs font-semibold text-[#B3B3B3] hover:text-white transition-colors cursor-pointer"
                >
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentSearches.map((term) => (
                  <div
                    key={term}
                    className="inline-flex items-center rounded-full bg-[#1C1C1C] hover:bg-[#282828] border border-white/10 transition-colors overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => handleQuickTermClick(term)}
                      className="inline-flex items-center gap-1.5 pl-3.5 pr-2 py-2 text-xs font-medium text-white cursor-pointer"
                    >
                      <Clock size={12} className="text-[#8A8A8A]" />
                      <span className="max-w-[180px] truncate">{term}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeRecentSearch(term, guest?.guestId)}
                      aria-label={`Remove ${term} from recent searches`}
                      className="pr-2.5 pl-1 py-2 text-[#8A8A8A] hover:text-white cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Trending Instant Searches */}
          <div>
            <h1 className="text-2xl font-extrabold text-white tracking-tight mb-3">
              Search Music
            </h1>
            <div className="flex flex-wrap gap-2">
              {POPULAR_SEARCHES.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => handleQuickTermClick(term)}
                  className="px-4 py-2 rounded-full bg-[#181818] hover:bg-[#282828] border border-white/10 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>

          {/* Dedicated Language Hubs on Browse (Top Songs + Language-Specific Albums) */}
          <section className="space-y-5">
            <div className="space-y-3">
              <div>
                <h2 className="text-xl font-bold text-white tracking-tight">
                  Language Hubs · Songs &amp; Albums
                </h2>
                <p className="text-xs text-[#B3B3B3] mt-0.5">
                  Browse top tracks and movie soundtracks by language
                </p>
              </div>

              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {LANGUAGE_HUB_OPTIONS.map((hub) => {
                  const active = browseHubId === hub.id;
                  return (
                    <button
                      key={hub.id}
                      type="button"
                      onClick={() => setBrowseHubId(hub.id)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-black font-bold'
                          : 'bg-[#1F1F1F] hover:bg-[#2A2A2A] text-[#E5E5E5]'
                      }`}
                    >
                      {hub.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {loadingBrowseHub && !activeBrowseHub ? (
              <div className="flex overflow-x-auto no-scrollbar gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-6 sm:gap-4">
                {[0, 1, 2, 3, 4, 5].map((idx) => (
                  <div key={idx} className="w-[152px] shrink-0 sm:w-auto bg-[#181818] rounded-lg p-3.5">
                    <div className="aspect-square w-full rounded-md shimmer mb-3" />
                    <div className="h-3.5 w-3/4 rounded shimmer mb-2" />
                    <div className="h-3 w-1/2 rounded shimmer" />
                  </div>
                ))}
              </div>
            ) : activeBrowseHub ? (
              <div className="space-y-6">
                {activeBrowseHub.songs.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm sm:text-base font-bold text-white">
                        {activeBrowseHub.label} · Top Songs
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCategory({
                            id: `browse-hub-${activeBrowseHub.id}`,
                            title: activeBrowseHub.label,
                            subtitle: activeBrowseHub.subtitle,
                            query: activeBrowseHubOption.songQuery,
                            accentColor: activeBrowseHub.accentColor,
                            tracks: activeBrowseHub.songs,
                          })
                        }
                        className="text-xs font-bold text-[#B3B3B3] hover:text-white cursor-pointer"
                      >
                        Show all
                      </button>
                    </div>
                    <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-6 sm:gap-4">
                      {activeBrowseHub.songs.slice(0, 6).map((track) => (
                        <div key={track.id} className="w-[154px] shrink-0 snap-start sm:w-auto">
                          <TrackCard
                            track={track}
                            trackList={activeBrowseHub.songs}
                            onSelectArtist={onSelectArtist}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeBrowseHub.albums.length > 0 && (
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white mb-3">
                      {activeBrowseHub.label} · Albums &amp; Soundtracks
                    </h3>
                    <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-6 sm:gap-4">
                      {activeBrowseHub.albums.slice(0, 6).map((album) => (
                        <button
                          key={album.id}
                          type="button"
                          onClick={() => onSelectAlbum(album)}
                          className="group w-[154px] shrink-0 snap-start sm:w-auto bg-[#181818] hover:bg-[#282828] rounded-lg p-3.5 text-left transition-colors cursor-pointer"
                        >
                          <div className="aspect-square w-full mb-3 rounded-md overflow-hidden shadow-lg">
                            <MediaArtwork
                              src={album.image}
                              alt={album.name}
                              variant="album"
                              className="w-full h-full rounded-md"
                              iconSize={34}
                            />
                          </div>
                          <p className="text-sm font-semibold text-white truncate">{album.name}</p>
                          <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
                            {album.year ? `${album.year} · ` : ''}
                            {album.artistText}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </section>

          {/* Browse All Genre Cards */}
          <div>
            <h2 className="text-xl font-bold text-white tracking-tight mb-4">Browse All</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {genreCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() =>
                    onOpenCategory({
                      id: card.id,
                      title: card.title,
                      subtitle: card.subtitle,
                      query: card.query,
                      accentColor: card.color,
                      tracks: [],
                    })
                  }
                  style={{
                    background: `linear-gradient(135deg, ${card.color} 0%, #181818 135%)`,
                  }}
                  className="relative h-32 sm:h-36 rounded-lg p-4 text-left overflow-hidden group hover:brightness-110 transition-all cursor-pointer flex flex-col justify-between"
                >
                  <span className="text-lg font-extrabold text-white tracking-tight leading-tight pr-4">
                    {card.title}
                  </span>
                  <span className="text-xs text-white/75 line-clamp-2">{card.subtitle}</span>
                  <Disc3
                    size={56}
                    className="absolute -right-3 -bottom-3 text-black/25 group-hover:scale-110 transition-transform"
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 60fps Shimmer Skeleton Loading State */}
      {query.trim() && loading && (
        <div className="space-y-9 animate-view-enter" aria-busy="true" aria-label="Searching music">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              <div className="h-6 w-28 rounded shimmer" />
              <div className="bg-[#181818] rounded-lg p-5 min-h-[210px] flex flex-col justify-between">
                <div className="w-24 h-24 rounded-md shimmer" />
                <div className="space-y-2.5 mt-4">
                  <div className="h-7 w-2/3 rounded shimmer" />
                  <div className="h-3.5 w-1/2 rounded shimmer" />
                </div>
              </div>
            </div>
            <div className="lg:col-span-7 space-y-3">
              <div className="h-6 w-20 rounded shimmer" />
              <div className="space-y-2">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 px-3 py-2 rounded-md bg-white/[0.02]"
                  >
                    <div className="w-10 h-10 rounded shimmer shrink-0" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 w-3/5 rounded shimmer" />
                      <div className="h-2.5 w-2/5 rounded shimmer" />
                    </div>
                    <div className="h-3 w-10 rounded shimmer shrink-0" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="h-6 w-36 rounded shimmer" />
            <div className="flex overflow-x-auto no-scrollbar gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-6 sm:gap-4">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="w-[152px] shrink-0 sm:w-auto bg-[#181818] rounded-lg p-3.5 space-y-3">
                  <div className="aspect-square w-full rounded-md shimmer" />
                  <div className="h-3.5 w-3/4 rounded shimmer" />
                  <div className="h-2.5 w-1/2 rounded shimmer" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Search Results (Spotify Order: Top Result + Songs -> Albums & Movies Carousel -> Artists Carousel) */}
      {query.trim() && !loading && hasSearched && (
        <div className="space-y-9 animate-view-enter">
          {songs.length === 0 && artists.length === 0 && albums.length === 0 ? (
            <div className="text-center py-20">
              <h2 className="text-xl font-bold text-white mb-2">
                No results found for “{query}”
              </h2>
              <p className="text-sm text-[#B3B3B3]">
                Try checking your spelling or searching for an artist, song, or movie name.
              </p>
            </div>
          ) : (
            <>
              {/* 1. Top Result Hero Card + Top Songs List */}
              {categoryTab === 'all' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                  {/* Top Result Hero Card */}
                  <div className="lg:col-span-5 flex flex-col">
                    <h2 className="text-xl font-bold text-white mb-3">Top result</h2>

                    {topIsArtist && topArtistMatch ? (
                      <div
                        onClick={() => {
                          saveRecentSearch(topArtistMatch.name, guest?.guestId);
                          onSelectArtist(topArtistMatch);
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            saveRecentSearch(topArtistMatch.name, guest?.guestId);
                            onSelectArtist(topArtistMatch);
                          }
                        }}
                        className="group relative flex-1 bg-[#181818] hover:bg-[#282828] rounded-lg p-5 transition-colors cursor-pointer flex flex-col justify-between min-h-[210px]"
                      >
                        <MediaArtwork
                          src={topArtistMatch.image || topSong?.image}
                          alt={topArtistMatch.name}
                          variant="artist"
                          className="w-24 h-24 rounded-full shadow-xl mb-4"
                          iconSize={36}
                        />
                        <div className="pr-14">
                          <h3 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight truncate">
                            {topArtistMatch.name}
                          </h3>
                          <p className="text-xs text-[#B3B3B3] mt-1.5">
                            Artist · Open discography &amp; albums
                          </p>
                        </div>
                        {topSong && (
                          <button
                            type="button"
                            aria-label={`Play ${topArtistMatch.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              saveRecentSearch(topArtistMatch.name, guest?.guestId);
                              playTrack(topSong, songs);
                            }}
                            className="absolute right-5 bottom-5 w-12 h-12 rounded-full bg-[#1DB954] hover:bg-[#1ED760] hover:scale-105 text-black flex items-center justify-center shadow-xl transition-all cursor-pointer"
                          >
                            <Play size={22} fill="currentColor" className="ml-0.5" />
                          </button>
                        )}
                      </div>
                    ) : topSong ? (
                      <div
                        onClick={() => {
                          saveRecentSearch(query.trim(), guest?.guestId);
                          if (currentTrack?.id === topSong.id) togglePlayPause();
                          else playTrack(topSong, songs);
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            saveRecentSearch(query.trim(), guest?.guestId);
                            if (currentTrack?.id === topSong.id) togglePlayPause();
                            else playTrack(topSong, songs);
                          }
                        }}
                        className="group relative flex-1 bg-[#181818] hover:bg-[#282828] rounded-lg p-5 transition-colors cursor-pointer flex flex-col justify-between min-h-[210px]"
                      >
                        <MediaArtwork
                          src={topSong.image}
                          alt={topSong.title}
                          variant="track"
                          className="w-24 h-24 rounded-md shadow-xl mb-4"
                          iconSize={36}
                        />
                        <div className="pr-14">
                          <h3 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight truncate">
                            {topSong.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#B3B3B3] mt-2">
                            <span>Song</span>
                            <span aria-hidden="true">·</span>
                            <ClickableArtists
                              artists={topSong.artists}
                              onSelectArtist={onSelectArtist}
                              className="text-xs text-white font-medium inline"
                            />
                            {topSong.year && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">{topSong.year}</span>
                              </>
                            )}
                            {topSong.playCount && topSong.playCount > 0 ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {formatCount(topSong.playCount)} plays
                                </span>
                              </>
                            ) : null}
                          </div>
                          {topSong.localizedSubtitle && (
                            <p className="text-[11px] font-semibold text-[#1DB954] mt-1.5 truncate">
                              {topSong.localizedSubtitle}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={
                            currentTrack?.id === topSong.id && isPlaying
                              ? `Pause ${topSong.title}`
                              : `Play ${topSong.title}`
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            saveRecentSearch(query.trim(), guest?.guestId);
                            if (currentTrack?.id === topSong.id) togglePlayPause();
                            else playTrack(topSong, songs);
                          }}
                          className="absolute right-5 bottom-5 w-12 h-12 rounded-full bg-[#1DB954] hover:bg-[#1ED760] hover:scale-105 text-black flex items-center justify-center shadow-xl transition-all cursor-pointer"
                        >
                          {currentTrack?.id === topSong.id && isPlaying ? (
                            <Pause size={22} fill="currentColor" />
                          ) : (
                            <Play size={22} fill="currentColor" className="ml-0.5" />
                          )}
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {/* Top 4 Songs List */}
                  <div className="lg:col-span-7 flex flex-col">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-xl font-bold text-white">Songs</h2>
                      {songs.length > 4 && (
                        <button
                          type="button"
                          onClick={() => setCategoryTab('songs')}
                          className="text-xs font-bold text-[#B3B3B3] hover:text-white cursor-pointer"
                        >
                          See all ({songs.length})
                        </button>
                      )}
                    </div>
                    <div className="space-y-0.5">
                      {songs.slice(0, 4).map((song, idx) => (
                        <TrackRow
                          key={song.id}
                          track={song}
                          index={idx}
                          trackList={songs}
                          onSelectArtist={onSelectArtist}
                          onRequestAddToPlaylist={onRequestAddToPlaylist}
                          showAlbum={false}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Category: Songs Only */}
              {categoryTab === 'songs' && (
                <section>
                  <h2 className="text-xl font-bold text-white mb-3">
                    Songs ({songs.length})
                  </h2>
                  {songs.length === 0 ? (
                    <p className="text-sm text-[#B3B3B3] py-8">No matching songs found.</p>
                  ) : (
                    <div className="space-y-0.5">
                      {songs.map((song, idx) => (
                        <TrackRow
                          key={song.id}
                          track={song}
                          index={idx}
                          trackList={songs}
                          onSelectArtist={onSelectArtist}
                          onRequestAddToPlaylist={onRequestAddToPlaylist}
                          showPlayCount
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* 2. Albums & Movies Carousel */}
              {(categoryTab === 'all' || categoryTab === 'albums') && albums.length > 0 && (
                <section>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-bold text-white">Albums &amp; Movies</h2>
                    {categoryTab === 'all' && albums.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setCategoryTab('albums')}
                        className="text-xs font-bold text-[#B3B3B3] hover:text-white cursor-pointer"
                      >
                        See all ({albums.length})
                      </button>
                    )}
                  </div>
                  <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 sm:gap-4">
                    {(categoryTab === 'albums' ? albums : albums.slice(0, 6)).map((album) => (
                      <button
                        key={album.id}
                        type="button"
                        onClick={() => {
                          saveRecentSearch(album.name, guest?.guestId);
                          onSelectAlbum(album);
                        }}
                        className="group w-[154px] shrink-0 snap-start sm:w-auto bg-[#181818] hover:bg-[#282828] rounded-lg p-3.5 text-left transition-colors cursor-pointer"
                      >
                        <div className="aspect-square w-full mb-3 rounded-md overflow-hidden shadow-lg">
                          <MediaArtwork
                            src={album.image}
                            alt={album.name}
                            variant="album"
                            className="w-full h-full rounded-md group-hover:scale-[1.03] transition-transform"
                            iconSize={34}
                          />
                        </div>
                        <p className="text-sm font-semibold text-white truncate">{album.name}</p>
                        <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
                          {album.year ? `${album.year} · ` : ''}
                          {album.artistText}
                        </p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {categoryTab === 'albums' && albums.length === 0 && (
                <p className="text-sm text-[#B3B3B3] py-8">
                  No matching albums or soundtracks found for “{query}”.
                </p>
              )}

              {/* 3. Artists Carousel */}
              {(categoryTab === 'all' || categoryTab === 'artists') && artists.length > 0 && (
                <section>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-bold text-white">Artists</h2>
                    {categoryTab === 'all' && artists.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setCategoryTab('artists')}
                        className="text-xs font-bold text-[#B3B3B3] hover:text-white cursor-pointer"
                      >
                        See all ({artists.length})
                      </button>
                    )}
                  </div>
                  <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 sm:gap-4">
                    {(categoryTab === 'artists' ? artists : artists.slice(0, 6)).map((artist) => (
                      <button
                        key={artist.id}
                        type="button"
                        onClick={() => {
                          saveRecentSearch(artist.name, guest?.guestId);
                          onSelectArtist(artist);
                        }}
                        className="group w-[148px] shrink-0 snap-start sm:w-auto bg-[#181818] hover:bg-[#282828] rounded-lg p-3.5 text-left transition-colors cursor-pointer"
                      >
                        <div className="aspect-square w-full mb-3 rounded-full overflow-hidden shadow-lg">
                          <MediaArtwork
                            src={artist.image}
                            alt={artist.name}
                            variant="artist"
                            className="w-full h-full rounded-full group-hover:scale-[1.03] transition-transform"
                            iconSize={34}
                          />
                        </div>
                        <p className="text-sm font-semibold text-white truncate">{artist.name}</p>
                        <p className="text-xs text-[#B3B3B3] mt-0.5">Artist</p>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {categoryTab === 'artists' && artists.length === 0 && (
                <p className="text-sm text-[#B3B3B3] py-8">
                  No matching artists found for “{query}”.
                </p>
              )}

              {/* 4. Multi-Language Versions Preview Shelf (in All tab when >= 2 languages available) */}
              {categoryTab === 'all' && languageVersions.length >= 2 && (
                <section>
                  <div className="flex items-center justify-between mb-3.5">
                    <div>
                      <h2 className="text-xl font-bold text-white flex items-center gap-2">
                        <Globe size={18} className="text-[#1DB954]" />
                        <span>Language Versions</span>
                      </h2>
                      <p className="text-xs text-[#B3B3B3] mt-0.5">
                        Available across {languageVersions.map((g) => g.language).join(', ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCategoryTab('versions')}
                      className="text-xs font-bold text-[#B3B3B3] hover:text-white cursor-pointer"
                    >
                      View all ({languageVersions.length})
                    </button>
                  </div>
                  <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 sm:gap-3.5">
                    {languageVersions.map((group) => {
                      const featured = group.tracks[0];
                      if (!featured) return null;
                      const isFeaturedActive = currentTrack?.id === featured.id;
                      return (
                        <button
                          key={group.language}
                          type="button"
                          onClick={() => {
                            if (isFeaturedActive) togglePlayPause();
                            else playTrack(featured, group.tracks);
                          }}
                          className="group w-[190px] shrink-0 snap-start sm:w-auto bg-[#181818] hover:bg-[#282828] border border-white/[0.06] rounded-lg p-3 text-left transition-colors cursor-pointer flex items-center gap-3"
                        >
                          <div className="relative w-12 h-12 rounded-md overflow-hidden shrink-0 shadow-md">
                            <MediaArtwork
                              src={featured.image}
                              alt={featured.title}
                              variant="track"
                              className="w-full h-full rounded-md"
                              iconSize={20}
                            />
                            <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                              {isFeaturedActive && isPlaying ? (
                                <Pause size={16} fill="currentColor" />
                              ) : (
                                <Play size={16} fill="currentColor" className="ml-0.5" />
                              )}
                            </div>
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="inline-block text-[10px] font-bold uppercase tracking-wider text-[#1DB954]">
                              {group.language}
                            </span>
                            <p
                              className={`text-xs font-bold truncate mt-0.5 ${
                                isFeaturedActive ? 'text-[#1DB954]' : 'text-white'
                              }`}
                            >
                              {featured.title}
                            </p>
                            <p className="text-[11px] text-[#B3B3B3] truncate">
                              {featured.localizedSubtitle || featured.album || featured.artistText}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Category: Language Versions Side-by-Side Comparison */}
              {categoryTab === 'versions' && (
                <section className="space-y-4">
                  <div>
                    <h2 className="text-xl font-bold text-white flex items-center gap-2">
                      <Globe size={19} className="text-[#1DB954]" />
                      <span>Language Versions for “{langIntent.coreQuery || query}”</span>
                    </h2>
                    <p className="text-xs text-[#B3B3B3] mt-1">
                      Play official Hindi, Tamil, Telugu, Malayalam, and Kannada dubbed or original editions side-by-side
                    </p>
                  </div>

                  {loadingVersions && languageVersions.length === 0 ? (
                    <div className="flex items-center gap-2.5 py-10 text-sm text-[#B3B3B3]">
                      <Loader2 size={18} className="animate-spin text-[#1DB954]" />
                      <span>Finding all regional language versions...</span>
                    </div>
                  ) : languageVersions.length === 0 ? (
                    <div className="bg-[#181818] rounded-xl p-6 text-center">
                      <p className="text-sm text-[#B3B3B3]">
                        No multi-language editions found for “{query}”. Try a pan-India movie track like “Hukum” or “Kesariya”.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                      {languageVersions.map((group) => (
                        <div
                          key={group.language}
                          className="bg-[#181818] border border-white/[0.07] rounded-xl p-4 flex flex-col gap-3"
                        >
                          <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                            <div className="flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-[#1DB954]" />
                              <h3 className="text-sm font-bold text-white">
                                {group.language} Version
                              </h3>
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-[#8A8A8A]">
                              {group.tracks.length} {group.tracks.length === 1 ? 'track' : 'tracks'}
                            </span>
                          </div>

                          <div className="space-y-2">
                            {group.tracks.map((track) => {
                              const active = currentTrack?.id === track.id;
                              return (
                                <div
                                  key={track.id}
                                  onClick={() => {
                                    if (active) togglePlayPause();
                                    else playTrack(track, group.tracks);
                                  }}
                                  role="button"
                                  tabIndex={0}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      if (active) togglePlayPause();
                                      else playTrack(track, group.tracks);
                                    }
                                  }}
                                  className={`group flex items-center gap-3 p-2 rounded-lg transition-colors cursor-pointer ${
                                    active ? 'bg-white/[0.09]' : 'hover:bg-white/[0.07]'
                                  }`}
                                >
                                  <div className="relative w-12 h-12 rounded-md overflow-hidden shrink-0 shadow-md">
                                    <MediaArtwork
                                      src={track.image}
                                      alt={track.title}
                                      variant="track"
                                      className="w-full h-full rounded-md"
                                      iconSize={20}
                                    />
                                    <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                      {active && isPlaying ? (
                                        <Pause size={16} fill="currentColor" />
                                      ) : (
                                        <Play size={16} fill="currentColor" className="ml-0.5" />
                                      )}
                                    </div>
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p
                                      className={`text-sm font-semibold truncate ${
                                        active ? 'text-[#1DB954]' : 'text-white'
                                      }`}
                                    >
                                      {track.title}
                                    </p>
                                    <p className="text-xs text-[#B3B3B3] truncate">
                                      {track.artistText}
                                    </p>
                                    {(track.localizedSubtitle || track.album) && (
                                      <p className="text-[11px] text-[#1DB954]/90 truncate mt-0.5">
                                        {track.localizedSubtitle || `From "${track.album}"`}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* More Matching Songs (in All tab) */}
              {categoryTab === 'all' && songs.length > 4 && (
                <section>
                  <h2 className="text-xl font-bold text-white mb-3">All Matching Tracks</h2>
                  <div className="space-y-0.5">
                    {songs.slice(4).map((song, idx) => (
                      <TrackRow
                        key={song.id}
                        track={song}
                        index={idx + 4}
                        trackList={songs}
                        onSelectArtist={onSelectArtist}
                        onRequestAddToPlaylist={onRequestAddToPlaylist}
                        showPlayCount
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
