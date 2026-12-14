import React, { useEffect, useMemo, useState } from 'react';
import {
  Disc3,
  Download,
  Heart,
  ListMusic,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AlbumSummary,
  ArtistRef,
  CategorySection,
  HOME_FILTER_TABS,
  HomeFilterTab,
  LANGUAGE_HUB_OPTIONS,
  LanguageHubData,
  LanguageHubId,
  MusicLanguage,
  Track,
} from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import { fetchHomeFeed, fetchLanguageHubFeed, fetchNewReleases } from '../services/saavnApi';
import { getGreeting, pickGradientColor } from '../utils/format';
import { MediaArtwork } from '../components/MediaArtwork';
import { TrackCard } from '../components/TrackCard';

interface DailyMixCardData {
  id: string;
  number: number;
  title: string;
  subtitle: string;
  accentColor: string;
  coverImage?: string;
  tracks: Track[];
  query: string;
}

interface HomeViewProps {
  onSelectArtist: (artist: ArtistRef) => void;
  onSelectAlbum: (album: AlbumSummary) => void;
  onOpenCategory: (section: CategorySection) => void;
  onOpenLiked: () => void;
  onOpenDownloads: () => void;
  onOpenPlaylist: (playlistId: string) => void;
}

const DAILY_MIX_COLORS = ['#1DB954', '#2E77D0', '#E13300', '#8D67AB'];

function pickDefaultLanguageHub(langs?: MusicLanguage[]): LanguageHubId {
  const first = langs?.[0];
  if (!first) return 'hindi';
  if (first === 'Tamil' || first === 'Telugu') return 'south';
  if (first === 'Punjabi') return 'punjabi';
  if (first === 'English' || first === 'K-Pop' || first === 'Spanish') return 'english';
  if (['Gujarati', 'Malayalam', 'Kannada', 'Marathi', 'Bhojpuri', 'Haryanvi'].includes(first)) {
    return 'regional';
  }
  return 'hindi';
}

export const HomeView: React.FC<HomeViewProps> = ({
  onSelectArtist,
  onSelectAlbum,
  onOpenCategory,
  onOpenLiked,
  onOpenDownloads,
  onOpenPlaylist,
}) => {
  const { guest, setShowLanguageModal } = useGuest();
  const { currentTrack, isPlaying, playTrack, playTrackList, togglePlayPause } = usePlayer();

  // Official Spotify Home top filter pills: All | Music | Daily Mixes | New Releases
  const [homeTab, setHomeTab] = useState<HomeFilterTab>('all');

  // Dedicated Language Hub state (Hindi Hits, Telugu & Tamil Latest, Punjabi Chartbusters, English Global, Gujarati & Regional)
  const [activeHubId, setActiveHubId] = useState<LanguageHubId>(() =>
    pickDefaultLanguageHub(guest?.languages)
  );
  const [hubCache, setHubCache] = useState<Partial<Record<LanguageHubId, LanguageHubData>>>({});
  const [loadingHub, setLoadingHub] = useState(false);

  const [sections, setSections] = useState<CategorySection[]>([]);
  const [newReleases, setNewReleases] = useState<Track[]>([]);
  const [featuredArtists, setFeaturedArtists] = useState<ArtistRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [heroAccent, setHeroAccent] = useState('#1f4e3d');

  const languagesKey = guest?.languages.join(',') || 'default';

  const loadFeed = async () => {
    setLoading(true);
    setError(null);
    try {
      const langs = guest?.languages || [];
      const [homeData, freshReleases] = await Promise.all([
        fetchHomeFeed(langs),
        fetchNewReleases(langs).catch(() => []),
      ]);
      setSections(homeData.sections);
      setFeaturedArtists(homeData.featuredArtists);
      setNewReleases(freshReleases);
      if (homeData.sections[0]?.accentColor) {
        setHeroAccent(homeData.sections[0].accentColor);
      }
    } catch {
      setError('Could not load live catalog right now. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFeed();
  }, [languagesKey]);

  // Load selected Language Hub (Top Songs + Language-Specific Albums) on demand & cache it
  useEffect(() => {
    if (hubCache[activeHubId]) {
      setLoadingHub(false);
      return;
    }

    let cancelled = false;
    setLoadingHub(true);
    fetchLanguageHubFeed(activeHubId)
      .then((data) => {
        if (!cancelled) {
          setHubCache((prev) => ({ ...prev, [activeHubId]: data }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingHub(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeHubId, hubCache]);

  const activeHubData = hubCache[activeHubId];
  const activeHubOption =
    LANGUAGE_HUB_OPTIONS.find((h) => h.id === activeHubId) || LANGUAGE_HUB_OPTIONS[0];

  // Dynamic Play Count Analytics from localStorage
  const sortedByPlays = useMemo(() => {
    if (!guest?.playCounts) return [];
    return Object.values(guest.playCounts)
      .filter((entry) => Boolean(entry?.track?.id))
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return b.lastPlayed - a.lastPlayed;
      });
  }, [guest?.playCounts]);

  const onRepeatEntries = useMemo(
    () => sortedByPlays.filter((entry) => entry.count >= 2).slice(0, 12),
    [sortedByPlays]
  );

  const heavyRotationTracks = useMemo(() => {
    const seen = new Set<string>();
    const list: Track[] = [];
    for (const entry of sortedByPlays) {
      if (!seen.has(entry.track.id)) {
        seen.add(entry.track.id);
        list.push(entry.track);
      }
      if (list.length >= 12) break;
    }
    return list;
  }, [sortedByPlays]);

  const jumpBackInTracks = useMemo(() => {
    return (guest?.recentlyPlayed || []).slice(0, 12);
  }, [guest?.recentlyPlayed]);

  // Auto-generate Personalized Daily Mixes 1-4 ("Made For [Guest_ID]")
  const dailyMixes: DailyMixCardData[] = useMemo(() => {
    const allCatalogTracks = sections.flatMap((s) => s.tracks);
    const liked = guest?.likedSongs || [];
    const recent = guest?.recentlyPlayed || [];
    const langs = guest?.languages || [];

    const dedupe = (arr: Track[]) => {
      const seen = new Set<string>();
      return arr.filter((t) => {
        if (!t?.id || seen.has(t.id)) return false;
        seen.add(t.id);
        return true;
      });
    };

    const mixes: DailyMixCardData[] = [];

    const mix1Tracks = dedupe([
      ...liked.slice(0, 8),
      ...heavyRotationTracks.slice(0, 8),
      ...(sections[0]?.tracks || []),
    ]).slice(0, 25);

    if (mix1Tracks.length > 0) {
      const artistsLabel = Array.from(
        new Set(mix1Tracks.slice(0, 5).map((t) => t.artists[0]?.name).filter(Boolean))
      )
        .slice(0, 3)
        .join(', ');
      mixes.push({
        id: 'daily-mix-1',
        number: 1,
        title: 'Daily Mix 1',
        subtitle: artistsLabel ? `${artistsLabel} and more` : 'Your personal favorites mix',
        accentColor: DAILY_MIX_COLORS[0],
        coverImage: mix1Tracks[0]?.image,
        tracks: mix1Tracks,
        query: sections[0]?.query || 'trending hits',
      });
    }

    const poolConfigs = [
      {
        num: 2,
        tracks: dedupe([
          ...recent.slice(0, 6),
          ...(sections[1]?.tracks || []),
          ...allCatalogTracks.slice(6, 16),
        ]),
        query: sections[1]?.query || (langs[1] ? `${langs[1]} hits` : 'hindi hits'),
        fallbackSub: 'Your recent plays and similar artists',
      },
      {
        num: 3,
        tracks: dedupe([
          ...(sections[2]?.tracks || []),
          ...newReleases.slice(0, 10),
          ...allCatalogTracks.slice(12, 22),
        ]),
        query: sections[2]?.query || (langs[2] ? `${langs[2]} hits` : 'punjabi hits'),
        fallbackSub: 'Fresh beats and chart crossovers',
      },
      {
        num: 4,
        tracks: dedupe([
          ...newReleases.slice(0, 12),
          ...(sections[3]?.tracks || []),
          ...allCatalogTracks.slice(0, 12),
        ]),
        query: sections[3]?.query || 'new releases 2026',
        fallbackSub: 'New discoveries tuned to your taste',
      },
    ];

    for (const cfg of poolConfigs) {
      const list = cfg.tracks.slice(0, 25);
      if (list.length === 0) continue;
      const names = Array.from(
        new Set(list.slice(0, 5).map((t) => t.artists[0]?.name).filter(Boolean))
      )
        .slice(0, 3)
        .join(', ');
      mixes.push({
        id: `daily-mix-${cfg.num}`,
        number: cfg.num,
        title: `Daily Mix ${cfg.num}`,
        subtitle: names ? `${names} and more` : cfg.fallbackSub,
        accentColor: DAILY_MIX_COLORS[cfg.num - 1],
        coverImage: list[0]?.image,
        tracks: list,
        query: cfg.query,
      });
    }

    return mixes.slice(0, 4);
  }, [sections, newReleases, guest?.likedSongs, guest?.recentlyPlayed, guest?.languages, heavyRotationTracks]);

  // Explore More large rounded square cards
  const exploreMoreCards = useMemo(() => {
    const items = [
      {
        id: 'wrapped-2026',
        kicker: 'Wrapped',
        title: 'Your 2026 Rewind',
        subtitle: 'Top anthems & biggest plays of the year',
        gradient: 'from-[#1DB954] via-[#157a3c] to-[#0d2818]',
        accentColor: '#1f4e3d',
        coverImage: heavyRotationTracks[0]?.image || newReleases[0]?.image,
        query: 'top hits 2026 Arijit Singh Karan Aujla',
        tracks: [...heavyRotationTracks, ...newReleases].slice(0, 25),
      },
      {
        id: 'discover-weekly',
        kicker: 'Made for you',
        title: 'Discover Weekly',
        subtitle: 'Fresh global & Indian gems tailored to you',
        gradient: 'from-[#450af5] via-[#2b1475] to-[#121212]',
        accentColor: '#3a2463',
        coverImage: newReleases[1]?.image || sections[0]?.tracks[0]?.image,
        query: 'trending indie pop hindi tamil punjabi',
        tracks: [...newReleases, ...(sections[0]?.tracks || [])].slice(0, 25),
      },
      {
        id: 'late-night-drive',
        kicker: 'Mood mix',
        title: 'Late Night Drive',
        subtitle: 'Velvet R&B, acoustic melodies & chill bass',
        gradient: 'from-[#0d6e8a] via-[#143a4d] to-[#121212]',
        accentColor: '#1f4452',
        coverImage: sections[1]?.tracks[0]?.image || jumpBackInTracks[0]?.image,
        query: 'chill romantic lofi night drive hits',
        tracks: [...(sections[1]?.tracks || []), ...jumpBackInTracks].slice(0, 25),
      },
      {
        id: 'workout-boost',
        kicker: 'High energy',
        title: 'High-Voltage Boost',
        subtitle: 'Punjabi bangers, hip-hop & high-tempo drops',
        gradient: 'from-[#e13300] via-[#7a1e0a] to-[#121212]',
        accentColor: '#5c2618',
        coverImage: sections[2]?.tracks[0]?.image || newReleases[2]?.image,
        query: 'Karan Aujla Diljit Honey Singh workout',
        tracks: [...(sections[2]?.tracks || []), ...newReleases].slice(0, 25),
      },
    ];
    return items;
  }, [heavyRotationTracks, newReleases, sections, jumpBackInTracks]);

  // Frequent artists from playCounts or featured
  const topFrequentArtists = useMemo(() => {
    const artistCountMap = new Map<string, { artist: ArtistRef; count: number }>();
    for (const entry of sortedByPlays) {
      const primary = entry.track.artists[0];
      if (!primary?.name) continue;
      const key = primary.name.toLowerCase();
      const prev = artistCountMap.get(key);
      artistCountMap.set(key, {
        artist: prev?.artist || { ...primary, image: primary.image || entry.track.image },
        count: (prev?.count || 0) + entry.count,
      });
    }
    const ranked = Array.from(artistCountMap.values())
      .sort((a, b) => b.count - a.count)
      .map((item) => item.artist);

    const seen = new Set(ranked.map((a) => a.name.toLowerCase()));
    for (const fa of featuredArtists) {
      if (!seen.has(fa.name.toLowerCase())) {
        seen.add(fa.name.toLowerCase());
        ranked.push(fa);
      }
    }
    return ranked;
  }, [sortedByPlays, featuredArtists]);

  // Exact Spotify 2-Column Quick-Access Grid (8 compact horizontal cards)
  const quickAccessItems = useMemo(() => {
    type QuickItem = {
      id: string;
      title: string;
      subtitle?: string;
      image?: string;
      accent: string;
      kind: 'liked' | 'downloads' | 'playlist' | 'artist' | 'track';
      onOpen: () => void;
      onPlay?: () => void;
      isPlayingThis?: boolean;
    };

    const items: QuickItem[] = [
      {
        id: 'qa-liked',
        title: 'Liked Songs',
        subtitle: `${guest?.likedSongs.length || 0} saved`,
        accent: '#46269e',
        kind: 'liked',
        onOpen: onOpenLiked,
        onPlay:
          guest && guest.likedSongs.length > 0
            ? () => playTrackList(guest.likedSongs, 0)
            : undefined,
      },
    ];

    if (guest && guest.downloadedTracks.length > 0) {
      items.push({
        id: 'qa-downloads',
        title: 'Downloads',
        subtitle: `${guest.downloadedTracks.length} offline`,
        accent: '#185936',
        kind: 'downloads',
        onOpen: onOpenDownloads,
        onPlay: () => playTrackList(guest.downloadedTracks, 0),
      });
    }

    // Add up to 2 user playlists
    for (const pl of (guest?.playlists || []).slice(0, 2)) {
      items.push({
        id: `qa-pl-${pl.id}`,
        title: pl.name,
        subtitle: `${pl.tracks.length} tracks`,
        image: pl.coverImage || pl.tracks[0]?.image,
        accent: pickGradientColor(pl.name),
        kind: 'playlist',
        onOpen: () => onOpenPlaylist(pl.id),
        onPlay: pl.tracks.length > 0 ? () => playTrackList(pl.tracks, 0) : undefined,
      });
    }

    // Add up to 2 frequent/top artists
    for (const artist of topFrequentArtists.slice(0, 2)) {
      if (items.length >= 6) break;
      items.push({
        id: `qa-artist-${artist.id}`,
        title: artist.name,
        subtitle: 'Artist',
        image: artist.image,
        accent: pickGradientColor(artist.name),
        kind: 'artist',
        onOpen: () => onSelectArtist(artist),
      });
    }

    // Fill remaining slots up to 8 with recent tracks or new releases
    const fillPool = [
      ...jumpBackInTracks,
      ...newReleases,
      ...sections.flatMap((s) => s.tracks.slice(0, 2)),
    ];
    const usedIds = new Set<string>();
    for (const track of fillPool) {
      if (items.length >= 8) break;
      if (usedIds.has(track.id)) continue;
      usedIds.add(track.id);
      const active = currentTrack?.id === track.id;
      items.push({
        id: `qa-track-${track.id}`,
        title: track.title,
        subtitle: track.artists[0]?.name,
        image: track.image,
        accent: pickGradientColor(track.title),
        kind: 'track',
        isPlayingThis: active && isPlaying,
        onOpen: () => (active ? togglePlayPause() : playTrack(track, fillPool)),
        onPlay: () => (active ? togglePlayPause() : playTrack(track, fillPool)),
      });
    }

    return items.slice(0, 8);
  }, [
    guest,
    topFrequentArtists,
    jumpBackInTracks,
    newReleases,
    sections,
    currentTrack?.id,
    isPlaying,
    onOpenLiked,
    onOpenDownloads,
    onOpenPlaylist,
    onSelectArtist,
    playTrack,
    playTrackList,
    togglePlayPause,
  ]);

  const newReleasesSection: CategorySection = {
    id: 'new-releases-2026',
    title: 'New Releases',
    subtitle: 'Fresh live 2026 releases across Hindi, Telugu, Tamil, Punjabi & Global charts',
    query: 'new releases 2026',
    accentColor: '#1f4e3d',
    tracks: newReleases,
  };

  const guestInitial = guest?.guestId?.replace(/^Guest_#?/i, '').charAt(0)?.toUpperCase() || 'G';

  const showQuickAccess = homeTab === 'all' || homeTab === 'music';
  const showMadeForYou = homeTab === 'all' || homeTab === 'daily_mixes';
  const showExploreMore = homeTab === 'all' || homeTab === 'daily_mixes';
  const showNewReleases = homeTab === 'all' || homeTab === 'new_releases';
  const showLanguageHubs = homeTab === 'all' || homeTab === 'music' || homeTab === 'new_releases';
  const showPersonalHistory = homeTab === 'all' || homeTab === 'music' || homeTab === 'daily_mixes';
  const showCatalogShelves = homeTab === 'all' || homeTab === 'music' || homeTab === 'new_releases';

  const visibleCatalogSections =
    homeTab === 'new_releases'
      ? sections.filter((s) =>
          ['modules-trending', 'live-india-top-25', 'live-global-top-25'].includes(s.id)
        )
      : sections;

  return (
    <div className="min-h-full pb-12">
      {/* Official Spotify Dynamic Top Gradient Header */}
      <div
        className="px-4 sm:px-6 lg:px-8 pt-4 pb-6 transition-colors duration-500"
        style={{
          background: `linear-gradient(180deg, ${heroAccent}99 0%, #121212 100%)`,
        }}
      >
        {/* Top Row: Guest Profile Avatar + Official Spotify Horizontal Filter Pills (All / Music / Daily Mixes / New Releases) */}
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full py-0.5">
            <button
              type="button"
              onClick={() => setShowLanguageModal(true)}
              aria-label={`Guest profile ${guest?.guestId || 'Guest'} language settings`}
              title={`${guest?.guestId || 'Guest'} · Edit music languages`}
              className="w-8 h-8 rounded-full bg-[#1DB954] hover:bg-[#1ED760] active:scale-95 text-black text-xs font-extrabold flex items-center justify-center shrink-0 shadow-md transition-transform cursor-pointer"
            >
              {guestInitial}
            </button>

            {HOME_FILTER_TABS.map((tab) => {
              const active = homeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHomeTab(tab.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#1DB954] text-black font-bold'
                      : 'bg-white/[0.11] hover:bg-white/[0.18] text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowLanguageModal(true)}
            className="hidden sm:inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-black/40 hover:bg-black/65 border border-white/10 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal size={13} className="text-[#1DB954]" />
            <span>Music Languages</span>
          </button>
        </div>

        {/* Time-of-day Greeting */}
        <div className="mb-4">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            {getGreeting()}
          </h1>
          <p className="text-xs sm:text-sm text-white/75 mt-0.5">
            {guest?.languages && guest.languages.length > 0
              ? `Tuned for ${guest.languages.join(' · ')}`
              : 'Global & Indian mix curated for your session'}
          </p>
        </div>

        {/* Exact Spotify 2-Column Mobile / 4-Column Desktop Quick-Access Grid (8 Compact Horizontal Cards) */}
        {showQuickAccess && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {quickAccessItems.map((item) => (
              <div
                key={item.id}
                onClick={item.onOpen}
                onMouseEnter={() => setHeroAccent(item.accent)}
                onTouchStart={() => setHeroAccent(item.accent)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') item.onOpen();
                }}
                className="group flex items-center justify-between bg-white/[0.08] hover:bg-white/[0.18] active:scale-[0.98] rounded-md overflow-hidden transition-all cursor-pointer h-14 pr-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0 h-full">
                  {item.kind === 'liked' ? (
                    <div className="w-14 h-full bg-gradient-to-br from-[#450af5] to-[#c4efd9] flex items-center justify-center shrink-0">
                      <Heart size={20} fill="#ffffff" className="text-white" />
                    </div>
                  ) : item.kind === 'downloads' ? (
                    <div className="w-14 h-full bg-gradient-to-br from-[#1DB954] to-[#0f4725] flex items-center justify-center shrink-0">
                      <Download size={20} className="text-white" />
                    </div>
                  ) : item.kind === 'playlist' && !item.image ? (
                    <div className="w-14 h-full bg-[#282828] flex items-center justify-center shrink-0 text-[#B3B3B3]">
                      <ListMusic size={20} />
                    </div>
                  ) : (
                    <MediaArtwork
                      src={item.image}
                      alt={item.title}
                      variant={item.kind === 'artist' ? 'artist' : 'track'}
                      className="w-14 h-full rounded-none"
                      iconSize={20}
                    />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-xs sm:text-sm font-bold truncate ${
                        item.isPlayingThis ? 'text-[#1DB954]' : 'text-white'
                      }`}
                    >
                      {item.title}
                    </p>
                    {item.subtitle && (
                      <p className="text-[11px] text-[#B3B3B3] truncate hidden sm:block">
                        {item.subtitle}
                      </p>
                    )}
                  </div>
                </div>

                {item.onPlay && (
                  <button
                    type="button"
                    aria-label={item.isPlayingThis ? `Pause ${item.title}` : `Play ${item.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      item.onPlay?.();
                    }}
                    className={`w-9 h-9 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black flex items-center justify-center shadow-lg transition-opacity cursor-pointer shrink-0 ${
                      item.isPlayingThis ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    {item.isPlayingThis ? (
                      <Pause size={16} fill="currentColor" />
                    ) : (
                      <Play size={16} fill="currentColor" className="ml-0.5" />
                    )}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Personalized Spotify Shelves */}
      <div className="px-4 sm:px-6 lg:px-8 space-y-9 mt-2">
        {loading && (
          <div className="space-y-8">
            {[0, 1, 2].map((row) => (
              <div key={row}>
                <div className="h-6 w-48 rounded shimmer mb-4" />
                <div className="flex overflow-x-auto no-scrollbar gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                  {[0, 1, 2, 3, 4, 5].map((card) => (
                    <div
                      key={card}
                      className="w-[152px] shrink-0 sm:w-auto bg-[#181818] rounded-lg p-3.5"
                    >
                      <div className="aspect-square w-full rounded-md shimmer mb-3.5" />
                      <div className="h-4 w-3/4 rounded shimmer mb-2" />
                      <div className="h-3 w-1/2 rounded shimmer" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="bg-[#181818] border border-white/10 rounded-xl p-8 text-center max-w-md mx-auto">
            <p className="text-sm text-[#B3B3B3] mb-4">{error}</p>
            <button
              type="button"
              onClick={() => void loadFeed()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-sm font-bold cursor-pointer"
            >
              <RefreshCw size={15} />
              <span>Retry</span>
            </button>
          </div>
        )}

        {!loading && !error && (
          <>
            {/* 1. Made For You — Daily Mixes 1-4 (Large Rounded Square Cards) */}
            {showMadeForYou && dailyMixes.length > 0 && (
              <section aria-labelledby="section-daily-mixes">
                <div className="flex items-end justify-between gap-4 mb-4">
                  <div>
                    <h2
                      id="section-daily-mixes"
                      className="text-xl sm:text-2xl font-bold text-white tracking-tight"
                    >
                      Made For You
                    </h2>
                    <p className="text-xs text-[#B3B3B3] mt-0.5">
                      Daily Mixes curated for {guest?.guestId}
                    </p>
                  </div>
                </div>

                <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-2 md:grid-cols-4 sm:gap-4">
                  {dailyMixes.map((mix) => (
                    <div
                      key={mix.id}
                      onClick={() =>
                        onOpenCategory({
                          id: mix.id,
                          title: mix.title,
                          subtitle: `Made for ${guest?.guestId} · ${mix.subtitle}`,
                          query: mix.query,
                          accentColor: mix.accentColor,
                          tracks: mix.tracks,
                        })
                      }
                      onMouseEnter={() => setHeroAccent(mix.accentColor)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          onOpenCategory({
                            id: mix.id,
                            title: mix.title,
                            subtitle: `Made for ${guest?.guestId} · ${mix.subtitle}`,
                            query: mix.query,
                            accentColor: mix.accentColor,
                            tracks: mix.tracks,
                          });
                        }
                      }}
                      className="group w-[166px] shrink-0 snap-start sm:w-auto bg-[#181818] hover:bg-[#282828] active:scale-[0.98] rounded-lg p-3.5 transition-all cursor-pointer flex flex-col"
                    >
                      <div className="relative aspect-square w-full mb-3.5 rounded-lg overflow-hidden shadow-lg">
                        <MediaArtwork
                          src={mix.coverImage}
                          alt={mix.title}
                          variant="playlist"
                          className="w-full h-full rounded-lg"
                          iconSize={40}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                        <div
                          className="absolute bottom-0 inset-x-0 h-1.5"
                          style={{ backgroundColor: mix.accentColor }}
                        />
                        <div className="absolute left-3 bottom-3.5 flex items-center gap-2">
                          <span
                            className="px-2 py-0.5 text-[11px] font-extrabold text-black rounded-xs"
                            style={{ backgroundColor: mix.accentColor }}
                          >
                            0{mix.number}
                          </span>
                          <span className="text-sm font-extrabold text-white drop-shadow">
                            Daily Mix
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={`Play ${mix.title}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            playTrackList(mix.tracks, 0);
                          }}
                          className="absolute right-2.5 bottom-3 w-11 h-11 rounded-full bg-[#1DB954] hover:bg-[#1ED760] hover:scale-105 text-black flex items-center justify-center shadow-xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                        >
                          <Play size={20} fill="currentColor" className="ml-0.5" />
                        </button>
                      </div>
                      <p className="text-sm font-bold text-white truncate">{mix.title}</p>
                      <p className="text-xs text-[#B3B3B3] line-clamp-2 mt-1 leading-relaxed">
                        {mix.subtitle}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 2. Explore More — Large Rounded Square Mix & Wrapped Cards */}
            {showExploreMore && (
              <section aria-labelledby="section-explore-more">
                <div className="flex items-end justify-between gap-4 mb-4">
                  <div>
                    <h2
                      id="section-explore-more"
                      className="text-xl sm:text-2xl font-bold text-white tracking-tight"
                    >
                      Explore more
                    </h2>
                    <p className="text-xs text-[#B3B3B3] mt-0.5">
                      Curated sessions, throwbacks &amp; discovery mixes
                    </p>
                  </div>
                </div>

                <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-2 md:grid-cols-4 sm:gap-4">
                  {exploreMoreCards.map((card) => (
                    <div
                      key={card.id}
                      onMouseEnter={() => setHeroAccent(card.accentColor)}
                      onClick={() =>
                        onOpenCategory({
                          id: card.id,
                          title: card.title,
                          subtitle: card.subtitle,
                          query: card.query,
                          accentColor: card.accentColor,
                          tracks: card.tracks,
                        })
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          onOpenCategory({
                            id: card.id,
                            title: card.title,
                            subtitle: card.subtitle,
                            query: card.query,
                            accentColor: card.accentColor,
                            tracks: card.tracks,
                          });
                        }
                      }}
                      className="group w-[166px] shrink-0 snap-start sm:w-auto bg-[#181818] hover:bg-[#282828] active:scale-[0.98] rounded-lg p-3.5 transition-all cursor-pointer flex flex-col"
                    >
                      <div
                        className={`relative aspect-square w-full mb-3.5 rounded-lg overflow-hidden bg-gradient-to-br ${card.gradient} shadow-lg`}
                      >
                        {card.coverImage && (
                          <MediaArtwork
                            src={card.coverImage}
                            alt={card.title}
                            variant="playlist"
                            className="w-full h-full rounded-lg opacity-45 mix-blend-luminosity"
                            iconSize={40}
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent p-3.5 flex flex-col justify-between">
                          <span className="text-[11px] font-semibold text-white/85">
                            {card.kicker}
                          </span>
                          <p className="text-base sm:text-lg font-extrabold text-white leading-tight pr-10">
                            {card.title}
                          </p>
                        </div>
                        {card.tracks.length > 0 && (
                          <button
                            type="button"
                            aria-label={`Play ${card.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              playTrackList(card.tracks, 0);
                            }}
                            className="absolute right-2.5 bottom-2.5 w-11 h-11 rounded-full bg-[#1DB954] hover:bg-[#1ED760] hover:scale-105 text-black flex items-center justify-center shadow-xl opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer"
                          >
                            <Play size={20} fill="currentColor" className="ml-0.5" />
                          </button>
                        )}
                      </div>
                      <p className="text-sm font-bold text-white truncate">{card.title}</p>
                      <p className="text-xs text-[#B3B3B3] line-clamp-2 mt-1 leading-relaxed">
                        {card.subtitle}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 3. New Releases Carousel (Large Rounded Square Cards) */}
            {showNewReleases && newReleases.length > 0 && (
              <section aria-labelledby="section-new-releases">
                <div className="flex items-end justify-between gap-4 mb-4">
                  <div className="min-w-0">
                    <h2
                      id="section-new-releases"
                      className="text-xl sm:text-2xl font-bold text-white tracking-tight truncate"
                    >
                      New Releases
                    </h2>
                    <p className="text-xs text-[#B3B3B3] mt-0.5 truncate">
                      Fresh live 2026 drops across Hindi, Tamil, Telugu, Punjabi &amp; Global charts
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenCategory(newReleasesSection)}
                    className="text-xs sm:text-sm font-bold text-[#B3B3B3] hover:text-white hover:underline transition-colors shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    Show all
                  </button>
                </div>

                <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                  {newReleases.slice(0, homeTab === 'new_releases' ? 18 : 8).map((track) => (
                    <div key={track.id} className="w-[158px] shrink-0 snap-start sm:w-auto">
                      <TrackCard
                        track={track}
                        trackList={newReleases}
                        onSelectArtist={onSelectArtist}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 4. Dedicated Language Hubs (Hindi Hits · Telugu & Tamil Latest · Punjabi Chartbusters · English Global · Gujarati & Regional) */}
            {showLanguageHubs && (
              <section aria-labelledby="section-language-hubs" className="space-y-6">
                <div className="space-y-3">
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <h2
                        id="section-language-hubs"
                        className="text-xl sm:text-2xl font-bold text-white tracking-tight"
                      >
                        Language Hubs
                      </h2>
                      <p className="text-xs text-[#B3B3B3] mt-0.5">
                        Top songs and language-specific albums across Indian &amp; global scenes
                      </p>
                    </div>
                  </div>

                  {/* Interactive Language Hub Selector */}
                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                    {LANGUAGE_HUB_OPTIONS.map((hub) => {
                      const active = activeHubId === hub.id;
                      return (
                        <button
                          key={hub.id}
                          type="button"
                          onClick={() => {
                            setActiveHubId(hub.id);
                            setHeroAccent(hub.accentColor);
                          }}
                          className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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

                {loadingHub && !activeHubData ? (
                  <div className="space-y-6">
                    <div className="flex overflow-x-auto no-scrollbar gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 sm:gap-4">
                      {[0, 1, 2, 3, 4, 5].map((idx) => (
                        <div
                          key={idx}
                          className="w-[154px] shrink-0 sm:w-auto bg-[#181818] rounded-lg p-3.5"
                        >
                          <div className="aspect-square w-full rounded-md shimmer mb-3" />
                          <div className="h-3.5 w-3/4 rounded shimmer mb-2" />
                          <div className="h-3 w-1/2 rounded shimmer" />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : activeHubData ? (
                  <div className="space-y-7">
                    {/* Language Hub — Top Songs */}
                    {activeHubData.songs.length > 0 && (
                      <div>
                        <div className="flex items-end justify-between gap-4 mb-3.5">
                          <div className="min-w-0">
                            <h3 className="text-base sm:text-lg font-bold text-white truncate">
                              {activeHubData.label} · Top Songs
                            </h3>
                            <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
                              {activeHubData.subtitle}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCategory({
                                id: `hub-${activeHubData.id}`,
                                title: activeHubData.label,
                                subtitle: activeHubData.subtitle,
                                query: activeHubOption.songQuery,
                                accentColor: activeHubData.accentColor,
                                tracks: activeHubData.songs,
                              })
                            }
                            className="text-xs font-bold text-[#B3B3B3] hover:text-white hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                          >
                            Show all
                          </button>
                        </div>

                        <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                          {activeHubData.songs.slice(0, 6).map((track) => (
                            <div key={track.id} className="w-[156px] shrink-0 snap-start sm:w-auto">
                              <TrackCard
                                track={track}
                                trackList={activeHubData.songs}
                                onSelectArtist={onSelectArtist}
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Language Hub — Language-Specific Albums & Soundtracks */}
                    {activeHubData.albums.length > 0 && (
                      <div>
                        <div className="flex items-center justify-between gap-4 mb-3.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <Disc3 size={17} className="text-[#1DB954] shrink-0" />
                            <h3 className="text-base sm:text-lg font-bold text-white truncate">
                              {activeHubData.label} · Albums &amp; Soundtracks
                            </h3>
                          </div>
                        </div>

                        <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                          {activeHubData.albums.slice(0, 6).map((album) => (
                            <button
                              key={album.id}
                              type="button"
                              onClick={() => onSelectAlbum(album)}
                              className="group w-[156px] shrink-0 snap-start sm:w-auto bg-[#181818] hover:bg-[#282828] active:scale-[0.98] rounded-lg p-3.5 text-left transition-all cursor-pointer flex flex-col"
                            >
                              <div className="aspect-square w-full mb-3 rounded-md overflow-hidden shadow-lg shadow-black/40">
                                <MediaArtwork
                                  src={album.image}
                                  alt={album.name}
                                  variant="album"
                                  className="w-full h-full rounded-md group-hover:scale-[1.03] transition-transform duration-200"
                                  iconSize={34}
                                />
                              </div>
                              <p className="text-sm font-semibold text-white truncate w-full">
                                {album.name}
                              </p>
                              <p className="text-xs text-[#B3B3B3] truncate mt-0.5 w-full">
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
            )}

            {/* 5. On Repeat */}
            {showPersonalHistory && onRepeatEntries.length > 0 && (
              <section aria-labelledby="section-on-repeat">
                <div className="flex items-end justify-between gap-4 mb-4">
                  <div>
                    <h2
                      id="section-on-repeat"
                      className="text-xl sm:text-2xl font-bold text-white tracking-tight"
                    >
                      On Repeat
                    </h2>
                    <p className="text-xs text-[#B3B3B3] mt-0.5">
                      Songs you can’t stop replaying right now
                    </p>
                  </div>
                </div>

                <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                  {onRepeatEntries.slice(0, 6).map((entry) => (
                    <div key={entry.track.id} className="w-[156px] shrink-0 snap-start sm:w-auto">
                      <TrackCard
                        track={entry.track}
                        trackList={onRepeatEntries.map((e) => e.track)}
                        onSelectArtist={onSelectArtist}
                        badgeText={`${entry.count}×`}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 6. Jump Back In */}
            {showPersonalHistory && jumpBackInTracks.length > 0 && (
              <section aria-labelledby="section-jump-back-in">
                <div className="flex items-end justify-between gap-4 mb-4">
                  <div>
                    <h2
                      id="section-jump-back-in"
                      className="text-xl sm:text-2xl font-bold text-white tracking-tight"
                    >
                      Jump Back In
                    </h2>
                    <p className="text-xs text-[#B3B3B3] mt-0.5">
                      Pick up right where you left off
                    </p>
                  </div>
                </div>

                <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                  {jumpBackInTracks.slice(0, 6).map((track) => (
                    <div key={track.id} className="w-[156px] shrink-0 snap-start sm:w-auto">
                      <TrackCard
                        track={track}
                        trackList={jumpBackInTracks}
                        onSelectArtist={onSelectArtist}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 7. Your Heavy Rotation */}
            {showPersonalHistory && heavyRotationTracks.length > 0 && (
              <section aria-labelledby="section-heavy-rotation">
                <div className="flex items-end justify-between gap-4 mb-4">
                  <div>
                    <h2
                      id="section-heavy-rotation"
                      className="text-xl sm:text-2xl font-bold text-white tracking-tight"
                    >
                      Your Heavy Rotation
                    </h2>
                    <p className="text-xs text-[#B3B3B3] mt-0.5">
                      Most played tracks for {guest?.guestId}
                    </p>
                  </div>
                </div>

                <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                  {heavyRotationTracks.slice(0, 6).map((track) => (
                    <div key={track.id} className="w-[156px] shrink-0 snap-start sm:w-auto">
                      <TrackCard
                        track={track}
                        trackList={heavyRotationTracks}
                        onSelectArtist={onSelectArtist}
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 8. Live Charts & Personalized Language Shelves */}
            {showCatalogShelves &&
              visibleCatalogSections.map((section) => (
                <section key={section.id} aria-labelledby={`section-${section.id}`}>
                  <div className="flex items-end justify-between gap-4 mb-4">
                    <div className="min-w-0">
                      <h2
                        id={`section-${section.id}`}
                        className="text-xl sm:text-2xl font-bold text-white tracking-tight truncate"
                      >
                        {section.title}
                      </h2>
                      <p className="text-xs text-[#B3B3B3] mt-0.5 truncate">{section.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenCategory(section)}
                      className="text-xs sm:text-sm font-bold text-[#B3B3B3] hover:text-white hover:underline transition-colors shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      Show all
                    </button>
                  </div>

                  <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                    {section.tracks.slice(0, 8).map((track) => (
                      <div key={track.id} className="w-[156px] shrink-0 snap-start sm:w-auto">
                        <TrackCard
                          track={track}
                          trackList={section.tracks}
                          onSelectArtist={onSelectArtist}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              ))}

            {/* 9. Popular Artists */}
            {(homeTab === 'all' || homeTab === 'music') && topFrequentArtists.length > 0 && (
              <section aria-labelledby="section-popular-artists">
                <div className="flex items-end justify-between gap-4 mb-4">
                  <div>
                    <h2
                      id="section-popular-artists"
                      className="text-xl sm:text-2xl font-bold text-white tracking-tight"
                    >
                      Popular Artists
                    </h2>
                    <p className="text-xs text-[#B3B3B3] mt-0.5">
                      Explore unlimited discographies &amp; language-wise albums
                    </p>
                  </div>
                </div>

                <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-4">
                  {topFrequentArtists.slice(0, 8).map((artist) => (
                    <button
                      key={artist.id}
                      type="button"
                      onClick={() => onSelectArtist(artist)}
                      className="group w-[148px] shrink-0 snap-start sm:w-auto bg-[#181818] hover:bg-[#282828] active:scale-[0.98] rounded-lg p-3.5 text-left transition-all duration-200 cursor-pointer"
                    >
                      <div className="aspect-square w-full mb-3.5 rounded-full overflow-hidden shadow-lg shadow-black/40">
                        <MediaArtwork
                          src={artist.image}
                          alt={artist.name}
                          variant="artist"
                          className="w-full h-full rounded-full group-hover:scale-[1.03] transition-transform duration-200"
                          iconSize={36}
                        />
                      </div>
                      <p className="text-sm font-semibold text-white truncate">{artist.name}</p>
                      <p className="text-xs text-[#B3B3B3] mt-0.5">Artist</p>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
