import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Disc3,
  Loader2,
  Pause,
  Play,
  Shuffle,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  ARTIST_LANGUAGE_FILTERS,
  AlbumSummary,
  ArtistLanguageFilter,
  ArtistProfile,
  ArtistRef,
  Track,
} from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import {
  fetchArtistAlbumsPage,
  fetchArtistLanguageSubset,
  fetchArtistProfile,
  getTrackDedupeKey,
  loadMoreArtistSongs,
} from '../services/saavnApi';
import { formatCount, pickGradientColor } from '../utils/format';
import {
  albumMatchesArtistLanguage,
  inferCanonicalLanguage,
  trackMatchesArtistLanguage,
} from '../utils/fuzzySearch';
import { MediaArtwork } from '../components/MediaArtwork';
import { TrackRow } from '../components/TrackRow';

interface ArtistViewProps {
  artistId: string;
  artistName: string;
  artistImage?: string;
  onBack: () => void;
  onSelectArtist: (artist: ArtistRef) => void;
  onSelectAlbum: (album: AlbumSummary) => void;
  onRequestAddToPlaylist: (track: Track) => void;
}

const MAX_CONSECUTIVE_EMPTY_BATCHES = 3;

export const ArtistView: React.FC<ArtistViewProps> = ({
  artistId,
  artistName,
  artistImage,
  onBack,
  onSelectArtist,
  onSelectAlbum,
  onRequestAddToPlaylist,
}) => {
  const { isFollowingArtist, toggleFollowArtist } = useGuest();
  const { currentTrack, isPlaying, playTrackList, togglePlayPause } = usePlayer();

  const [profile, setProfile] = useState<ArtistProfile | null>(null);
  const [songs, setSongs] = useState<Track[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [totalSongs, setTotalSongs] = useState<number>(0);
  const [totalAlbums, setTotalAlbums] = useState<number>(0);

  // Horizontal language filter pills inside Artist Page
  const [selectedLanguage, setSelectedLanguage] = useState<ArtistLanguageFilter>('All');
  const [loadingLanguageFilter, setLoadingLanguageFilter] = useState(false);
  const fetchedLangSubsetsRef = useRef<Set<string>>(new Set());

  const [loading, setLoading] = useState(true);
  const [loadingMoreSongs, setLoadingMoreSongs] = useState(false);
  const [loadingMoreAlbums, setLoadingMoreAlbums] = useState(false);
  const [hasMoreSongs, setHasMoreSongs] = useState(true);
  const [hasMoreAlbums, setHasMoreAlbums] = useState(true);

  const nextSongPageRef = useRef<number>(1);
  const nextAlbumPageRef = useRef<number>(0);
  const resolvedArtistIdRef = useRef<string>(artistId);
  const resolvedArtistNameRef = useRef<string>(artistName);
  const fetchedAlbumIdsRef = useRef<Set<string>>(new Set());
  const seenSongIdsRef = useRef<Set<string>>(new Set());
  const seenSongKeysRef = useRef<Set<string>>(new Set());
  const consecutiveEmptyBatchesRef = useRef<number>(0);
  const loadingSongsLockRef = useRef<boolean>(false);
  const infiniteSentinelRef = useRef<HTMLDivElement | null>(null);

  const filterAndTrackNewSongs = (incoming: Track[]): Track[] => {
    const added: Track[] = [];
    for (const track of incoming) {
      if (seenSongIdsRef.current.has(track.id)) continue;
      const key = getTrackDedupeKey(track);
      if (key !== '::' && seenSongKeysRef.current.has(key)) continue;
      seenSongIdsRef.current.add(track.id);
      if (key !== '::') seenSongKeysRef.current.add(key);
      added.push(track);
    }
    return added;
  };

  const mergeUniqueAlbums = (existing: AlbumSummary[], incoming: AlbumSummary[]): AlbumSummary[] => {
    const seen = new Set(existing.map((a) => a.id));
    const added = incoming.filter((a) => !seen.has(a.id));
    return added.length > 0 ? [...existing, ...added] : existing;
  };

  // Load initial profile + multi-source pages 1 & 2 (artist/songs + search/songs + albums + YT Music + iTunes)
  useEffect(() => {
    let active = true;
    setLoading(true);
    setSelectedLanguage('All');
    setLoadingLanguageFilter(false);
    setSongs([]);
    setAlbums([]);
    setTotalSongs(0);
    setTotalAlbums(0);
    setHasMoreSongs(true);
    setHasMoreAlbums(true);
    nextSongPageRef.current = 1;
    nextAlbumPageRef.current = 0;
    fetchedAlbumIdsRef.current = new Set();
    fetchedLangSubsetsRef.current = new Set();
    seenSongIdsRef.current = new Set();
    seenSongKeysRef.current = new Set();
    consecutiveEmptyBatchesRef.current = 0;
    loadingSongsLockRef.current = false;

    (async () => {
      const baseProfile = await fetchArtistProfile(artistId, artistName, artistImage);
      if (!active) return;

      const resolvedId = baseProfile.id || artistId;
      const resolvedName = baseProfile.name || artistName;
      resolvedArtistIdRef.current = resolvedId;
      resolvedArtistNameRef.current = resolvedName;
      setProfile(baseProfile);

      const [batch1, batch2, batch3, batch4] = await Promise.all([
        loadMoreArtistSongs(resolvedId, resolvedName, 1, fetchedAlbumIdsRef.current),
        loadMoreArtistSongs(resolvedId, resolvedName, 2, fetchedAlbumIdsRef.current),
        loadMoreArtistSongs(resolvedId, resolvedName, 3, fetchedAlbumIdsRef.current),
        loadMoreArtistSongs(resolvedId, resolvedName, 4, fetchedAlbumIdsRef.current),
      ]);

      if (!active) return;

      const combinedSongs = filterAndTrackNewSongs([
        ...baseProfile.topSongs,
        ...batch1.songs,
        ...batch2.songs,
        ...batch3.songs,
        ...batch4.songs,
      ]);

      const reportedTotalSongs = Math.max(
        batch1.totalSongs,
        batch2.totalSongs,
        batch3.totalSongs,
        batch4.totalSongs,
        combinedSongs.length
      );
      setSongs(combinedSongs);
      setTotalSongs(reportedTotalSongs);
      nextSongPageRef.current = 5;
      setHasMoreSongs(combinedSongs.length > 0);

      let combinedAlbums = mergeUniqueAlbums(
        [...baseProfile.topAlbums, ...baseProfile.singles],
        batch1.albums
      );
      combinedAlbums = mergeUniqueAlbums(combinedAlbums, batch2.albums);
      combinedAlbums = mergeUniqueAlbums(combinedAlbums, batch3.albums);
      combinedAlbums = mergeUniqueAlbums(combinedAlbums, batch4.albums);
      const reportedTotalAlbums = Math.max(
        batch1.totalAlbums,
        batch2.totalAlbums,
        batch3.totalAlbums,
        batch4.totalAlbums,
        combinedAlbums.length
      );
      setAlbums(combinedAlbums);
      setTotalAlbums(reportedTotalAlbums);
      nextAlbumPageRef.current = 4;
      setHasMoreAlbums(
        batch4.hasMoreAlbums ||
          batch3.hasMoreAlbums ||
          batch2.hasMoreAlbums ||
          batch1.hasMoreAlbums
      );

      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [artistId, artistName, artistImage]);

  // On-demand language subset fetcher when a user picks Hindi/Tamil/Telugu/Punjabi/English/Malayalam/Kannada
  useEffect(() => {
    if (loading || selectedLanguage === 'All') {
      setLoadingLanguageFilter(false);
      return;
    }

    const langKey = selectedLanguage.toLowerCase();
    if (fetchedLangSubsetsRef.current.has(langKey)) {
      setLoadingLanguageFilter(false);
      return;
    }

    const existingSongMatches = songs.filter((t) =>
      trackMatchesArtistLanguage(t, selectedLanguage, profile?.dominantLanguage)
    );
    const existingAlbumMatches = albums.filter((a) =>
      albumMatchesArtistLanguage(a, selectedLanguage, profile?.dominantLanguage)
    );

    if (existingSongMatches.length >= 8 && existingAlbumMatches.length >= 4) {
      fetchedLangSubsetsRef.current.add(langKey);
      return;
    }

    let cancelled = false;
    fetchedLangSubsetsRef.current.add(langKey);
    setLoadingLanguageFilter(true);

    fetchArtistLanguageSubset(resolvedArtistNameRef.current || artistName, selectedLanguage)
      .then(({ songs: extraSongs, albums: extraAlbums }) => {
        if (cancelled) return;
        const newlyAddedSongs = filterAndTrackNewSongs(extraSongs);
        if (newlyAddedSongs.length > 0) {
          setSongs((prev) => [...prev, ...newlyAddedSongs]);
        }
        if (extraAlbums.length > 0) {
          setAlbums((prev) => mergeUniqueAlbums(prev, extraAlbums));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLanguageFilter(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedLanguage, loading, artistName, profile?.dominantLanguage]);

  // Multi-source paginated "Load More Songs"
  const loadMoreSongs = useCallback(async () => {
    if (loadingSongsLockRef.current || !hasMoreSongs) return;
    loadingSongsLockRef.current = true;
    setLoadingMoreSongs(true);

    try {
      const p1 = nextSongPageRef.current;
      const p2 = p1 + 1;
      const [res1, res2] = await Promise.all([
        loadMoreArtistSongs(
          resolvedArtistIdRef.current,
          resolvedArtistNameRef.current,
          p1,
          fetchedAlbumIdsRef.current
        ),
        loadMoreArtistSongs(
          resolvedArtistIdRef.current,
          resolvedArtistNameRef.current,
          p2,
          fetchedAlbumIdsRef.current
        ),
      ]);

      nextSongPageRef.current = p2 + 1;
      const incomingSongs = [...res1.songs, ...res2.songs];
      const incomingAlbums = [...res1.albums, ...res2.albums];

      const newlyAdded = filterAndTrackNewSongs(incomingSongs);
      if (newlyAdded.length > 0) {
        setSongs((prev) => [...prev, ...newlyAdded]);
      }

      if (incomingAlbums.length > 0) {
        setAlbums((prev) => mergeUniqueAlbums(prev, incomingAlbums));
        nextAlbumPageRef.current = Math.max(nextAlbumPageRef.current, p2);
      }

      const bestTotalSongs = Math.max(res1.totalSongs, res2.totalSongs);
      if (bestTotalSongs > 0) {
        setTotalSongs((prev) => Math.max(prev, bestTotalSongs));
      }

      const bestTotalAlbums = Math.max(res1.totalAlbums, res2.totalAlbums);
      if (bestTotalAlbums > 0) {
        setTotalAlbums((prev) => Math.max(prev, bestTotalAlbums));
      }

      if (newlyAdded.length > 0) {
        consecutiveEmptyBatchesRef.current = 0;
      } else {
        consecutiveEmptyBatchesRef.current += 1;
        if (consecutiveEmptyBatchesRef.current >= MAX_CONSECUTIVE_EMPTY_BATCHES) {
          setHasMoreSongs(false);
        }
      }
    } finally {
      loadingSongsLockRef.current = false;
      setLoadingMoreSongs(false);
    }
  }, [hasMoreSongs]);

  const loadMoreAlbums = useCallback(async () => {
    if (loadingMoreAlbums || !hasMoreAlbums) return;
    setLoadingMoreAlbums(true);
    try {
      const page = nextAlbumPageRef.current;
      const res = await fetchArtistAlbumsPage(
        resolvedArtistIdRef.current,
        resolvedArtistNameRef.current,
        page
      );
      nextAlbumPageRef.current = page + 1;
      let added = 0;
      setAlbums((prev) => {
        const merged = mergeUniqueAlbums(prev, res.albums);
        added = merged.length - prev.length;
        return merged;
      });
      if (res.total > 0) setTotalAlbums((prev) => Math.max(prev, res.total));
      if (added === 0 || !res.hasMore) setHasMoreAlbums(false);
    } finally {
      setLoadingMoreAlbums(false);
    }
  }, [loadingMoreAlbums, hasMoreAlbums]);

  // Automatic Infinite Scroll observer for Artist Discography
  useEffect(() => {
    const sentinel = infiniteSentinelRef.current;
    if (!sentinel || loading || !hasMoreSongs || selectedLanguage !== 'All') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadMoreSongs();
        }
      },
      { rootMargin: '420px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loading, hasMoreSongs, selectedLanguage, loadMoreSongs]);

  // Filtered songs & albums by selected language pill
  const filteredSongs = useMemo(
    () =>
      songs.filter((track) =>
        trackMatchesArtistLanguage(track, selectedLanguage, profile?.dominantLanguage)
      ),
    [songs, selectedLanguage, profile?.dominantLanguage]
  );

  const filteredAlbums = useMemo(
    () =>
      albums.filter((album) =>
        albumMatchesArtistLanguage(album, selectedLanguage, profile?.dominantLanguage)
      ),
    [albums, selectedLanguage, profile?.dominantLanguage]
  );

  // Per-language counts across songs + albums for quiet inline count hints on filter pills
  const languageCounts = useMemo(() => {
    const counts: Partial<Record<ArtistLanguageFilter, number>> = {
      All: songs.length + albums.length,
    };
    for (const lang of ARTIST_LANGUAGE_FILTERS) {
      if (lang === 'All') continue;
      const sCount = songs.filter((t) =>
        trackMatchesArtistLanguage(t, lang, profile?.dominantLanguage)
      ).length;
      const aCount = albums.filter((a) =>
        albumMatchesArtistLanguage(a, lang, profile?.dominantLanguage)
      ).length;
      if (sCount + aCount > 0) {
        counts[lang] = sCount + aCount;
      }
    }
    return counts;
  }, [songs, albums, profile?.dominantLanguage]);

  // Group Albums & Soundtracks by language when viewing "All" and artist spans multiple languages
  const groupedAlbumsByLanguage = useMemo(() => {
    if (selectedLanguage !== 'All' || filteredAlbums.length === 0) return [];
    const map = new Map<string, AlbumSummary[]>();
    for (const alb of filteredAlbums) {
      const lang = inferCanonicalLanguage(
        alb.language,
        alb.name,
        alb.artistText,
        profile?.dominantLanguage
      );
      const label =
        lang === 'Other'
          ? 'More Releases'
          : lang === 'Hindi'
          ? 'Hindi Albums & Movies'
          : `${lang} Albums`;
      const existing = map.get(label) || [];
      existing.push(alb);
      map.set(label, existing);
    }
    return Array.from(map.entries())
      .map(([label, items]) => ({ label, items }))
      .sort((a, b) => {
        if (a.label === 'More Releases') return 1;
        if (b.label === 'More Releases') return -1;
        return b.items.length - a.items.length;
      });
  }, [selectedLanguage, filteredAlbums, profile?.dominantLanguage]);

  const displayName = profile?.name || artistName;
  const displayImage = profile?.image || artistImage;
  const accent = pickGradientColor(displayName);
  const following = isFollowingArtist(profile?.id || artistId, displayName);

  const activeTracksForPlay = filteredSongs.length > 0 ? filteredSongs : songs;
  const isPlayingThisArtist =
    Boolean(currentTrack) &&
    activeTracksForPlay.some((s) => s.id === currentTrack?.id) &&
    isPlaying;

  return (
    <div className="min-h-full pb-12">
      {/* Artist Hero Banner */}
      <div
        className="px-4 sm:px-6 lg:px-8 pt-4 pb-8"
        style={{
          background: `linear-gradient(180deg, ${accent} 0%, #121212 100%)`,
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
            src={displayImage}
            alt={displayName}
            variant="artist"
            className="w-40 h-40 sm:w-48 sm:h-48 rounded-full shadow-2xl shadow-black/60"
            iconSize={58}
          />
          <div className="min-w-0 flex-1">
            {profile?.isVerified !== false && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-white mb-2">
                <BadgeCheck size={18} className="text-[#3D91F4]" />
                <span>Verified Artist</span>
              </div>
            )}
            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-none">
              {displayName}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-white/80 mt-3">
              {profile?.followerCount && profile.followerCount > 0 ? (
                <span className="font-mono tabular-nums">
                  {formatCount(profile.followerCount)} followers
                </span>
              ) : (
                <span>Artist Profile</span>
              )}
              {profile?.dominantLanguage && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{profile.dominantLanguage}</span>
                </>
              )}
              {songs.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {songs.length}
                    {totalSongs > songs.length ? ` of ${totalSongs}` : ''} songs loaded
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div className="px-4 sm:px-6 lg:px-8 pt-5 pb-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={activeTracksForPlay.length === 0}
          onClick={() => {
            if (isPlayingThisArtist) {
              togglePlayPause();
            } else {
              playTrackList(activeTracksForPlay, 0, false);
            }
          }}
          className="inline-flex items-center gap-2.5 px-7 py-3 rounded-full bg-[#1DB954] hover:bg-[#1ED760] active:scale-[0.98] disabled:opacity-50 text-black text-sm font-bold shadow-lg shadow-[#1DB954]/20 transition-all cursor-pointer"
        >
          {isPlayingThisArtist ? (
            <>
              <Pause size={18} fill="currentColor" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play size={18} fill="currentColor" />
              <span>
                {selectedLanguage === 'All' ? 'Play All' : `Play ${selectedLanguage}`}
              </span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={activeTracksForPlay.length === 0}
          onClick={() => playTrackList(activeTracksForPlay, 0, true)}
          className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/10 hover:bg-white/15 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          <Shuffle size={16} />
          <span>Shuffle</span>
        </button>

        <button
          type="button"
          onClick={() =>
            toggleFollowArtist({
              id: profile?.id || artistId,
              name: displayName,
              image: displayImage,
            })
          }
          className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-sm font-semibold border transition-colors cursor-pointer ${
            following
              ? 'border-[#1DB954] text-[#1DB954] bg-[#1DB954]/10 hover:bg-[#1DB954]/20'
              : 'border-white/30 text-white hover:border-white'
          }`}
        >
          {following ? <UserCheck size={16} /> : <UserPlus size={16} />}
          <span>{following ? 'Following' : 'Follow'}</span>
        </button>
      </div>

      {/* Horizontal Language Filter Pills at Top of Artist Discography */}
      {!loading && (
        <div className="px-4 sm:px-6 lg:px-8 pt-2 pb-5">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {ARTIST_LANGUAGE_FILTERS.map((lang) => {
              const active = selectedLanguage === lang;
              const count = languageCounts[lang];
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setSelectedLanguage(lang)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#1DB954] text-black font-bold'
                      : 'bg-[#1F1F1F] hover:bg-[#2B2B2B] text-white'
                  }`}
                >
                  <span>{lang}</span>
                  {lang !== 'All' && count && count > 0 ? (
                    <span
                      className={`ml-1.5 text-[11px] font-mono tabular-nums ${
                        active ? 'text-black/70' : 'text-[#8A8A8A]'
                      }`}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
            {loadingLanguageFilter && (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#B3B3B3] pl-1 whitespace-nowrap shrink-0">
                <Loader2 size={13} className="animate-spin text-[#1DB954]" />
                <span>Loading {selectedLanguage}...</span>
              </span>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-20 gap-3 text-[#B3B3B3]">
          <Loader2 size={22} className="animate-spin text-[#1DB954]" />
          <span className="text-sm font-medium">Loading {artistName}’s complete discography...</span>
        </div>
      ) : (
        <div className="px-4 sm:px-6 lg:px-8 space-y-10">
          {/* SECTION 1: Popular Songs (Infinite Paginated Scroll + Language Filter) */}
          <section>
            <div className="flex items-end justify-between gap-4 mb-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  {selectedLanguage === 'All'
                    ? 'Popular Songs'
                    : `Popular ${selectedLanguage} Songs`}
                </h2>
                <p className="text-xs text-[#B3B3B3] mt-0.5 font-mono tabular-nums">
                  {filteredSongs.length} songs
                  {selectedLanguage === 'All' && totalSongs > songs.length
                    ? ` · ${totalSongs} total available`
                    : ''}
                </p>
              </div>
            </div>

            {filteredSongs.length > 0 ? (
              <>
                <div className="space-y-0.5">
                  {filteredSongs.map((track, idx) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      index={idx}
                      trackList={filteredSongs}
                      onSelectArtist={onSelectArtist}
                      onRequestAddToPlaylist={onRequestAddToPlaylist}
                      showPlayCount
                    />
                  ))}
                </div>

                {/* Infinite Scroll Sentinel + Explicit Load More Songs Button */}
                {selectedLanguage === 'All' && (
                  <div ref={infiniteSentinelRef} className="pt-6 flex flex-col items-center gap-3">
                    {hasMoreSongs ? (
                      <button
                        type="button"
                        disabled={loadingMoreSongs}
                        onClick={() => void loadMoreSongs()}
                        className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#242424] hover:bg-[#2E2E2E] border border-white/10 text-xs font-bold text-white transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {loadingMoreSongs && (
                          <Loader2 size={14} className="animate-spin text-[#1DB954]" />
                        )}
                        <span>
                          {loadingMoreSongs
                            ? 'Loading more songs...'
                            : `Load More Songs (${songs.length} loaded)`}
                        </span>
                      </button>
                    ) : (
                      <p className="text-xs text-[#7A7A7A] font-mono tabular-nums">
                        All {songs.length} available songs loaded
                      </p>
                    )}
                  </div>
                )}
              </>
            ) : loadingLanguageFilter ? (
              <div className="flex items-center gap-2.5 py-8 text-sm text-[#B3B3B3]">
                <Loader2 size={16} className="animate-spin text-[#1DB954]" />
                <span>Searching {displayName}’s {selectedLanguage} tracks...</span>
              </div>
            ) : (
              <div className="bg-[#181818] rounded-xl p-6 text-center">
                <p className="text-sm text-[#B3B3B3]">
                  No {selectedLanguage} songs found for {displayName}.
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedLanguage('All')}
                  className="mt-3 px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold text-white cursor-pointer"
                >
                  Show all languages
                </button>
              </div>
            )}
          </section>

          {/* SECTION 2: Albums & Soundtracks (Grouped / Filterable by Language) */}
          <section className="space-y-6">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-white">
                  {selectedLanguage === 'All'
                    ? 'Albums & Soundtracks'
                    : `${selectedLanguage} Albums & Soundtracks`}
                </h2>
                <p className="text-xs text-[#B3B3B3] mt-0.5 font-mono tabular-nums">
                  Showing {filteredAlbums.length}
                  {selectedLanguage === 'All' && totalAlbums > albums.length
                    ? ` of ${totalAlbums}`
                    : ''}{' '}
                  releases
                </p>
              </div>
              {selectedLanguage === 'All' && hasMoreAlbums && (
                <button
                  type="button"
                  disabled={loadingMoreAlbums}
                  onClick={() => void loadMoreAlbums()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  {loadingMoreAlbums ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Disc3 size={13} />
                  )}
                  <span>{loadingMoreAlbums ? 'Loading...' : 'Load More Albums'}</span>
                </button>
              )}
            </div>

            {filteredAlbums.length === 0 ? (
              loadingLanguageFilter ? (
                <div className="flex items-center gap-2.5 py-6 text-sm text-[#B3B3B3]">
                  <Loader2 size={16} className="animate-spin text-[#1DB954]" />
                  <span>Loading {selectedLanguage} albums...</span>
                </div>
              ) : (
                <p className="text-sm text-[#B3B3B3]">
                  No {selectedLanguage === 'All' ? '' : `${selectedLanguage} `}albums or soundtracks available yet.
                </p>
              )
            ) : selectedLanguage === 'All' && groupedAlbumsByLanguage.length > 1 ? (
              /* Multi-lingual Artist: Separate Language-Grouped Album Shelves */
              <div className="space-y-7">
                {groupedAlbumsByLanguage.map((group) => (
                  <div key={group.label}>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-base font-bold text-white">{group.label}</h3>
                      <span className="text-xs text-[#8A8A8A] font-mono tabular-nums">
                        {group.items.length} {group.items.length === 1 ? 'release' : 'releases'}
                      </span>
                    </div>
                    <div className="flex overflow-x-auto no-scrollbar snap-x gap-3.5 sm:grid sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 sm:gap-4">
                      {group.items.map((album) => (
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
                              className="w-full h-full rounded-md group-hover:scale-[1.03] transition-transform"
                              iconSize={34}
                            />
                          </div>
                          <p className="text-sm font-semibold text-white truncate">{album.name}</p>
                          <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
                            {album.year ? `${album.year} · ` : ''}
                            {album.songCount ? `${album.songCount} tracks` : 'Album / Soundtrack'}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              /* Single Language Filter Active or Single-Language Artist */
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                {filteredAlbums.map((album) => (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() => onSelectAlbum(album)}
                    className="group bg-[#181818] hover:bg-[#282828] rounded-lg p-3.5 text-left transition-colors cursor-pointer"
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
                      {album.songCount ? `${album.songCount} tracks` : 'Album / Soundtrack'}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Similar Artists */}
          {profile && profile.similarArtists.length > 0 && (
            <section>
              <h2 className="text-xl sm:text-2xl font-bold text-white mb-4">Fans also like</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                {profile.similarArtists.slice(0, 6).map((sim) => (
                  <button
                    key={sim.id}
                    type="button"
                    onClick={() => onSelectArtist(sim)}
                    className="group bg-[#181818] hover:bg-[#282828] rounded-lg p-3.5 text-left transition-colors cursor-pointer"
                  >
                    <div className="aspect-square w-full mb-3 rounded-full overflow-hidden shadow-lg">
                      <MediaArtwork
                        src={sim.image}
                        alt={sim.name}
                        variant="artist"
                        className="w-full h-full rounded-full"
                        iconSize={34}
                      />
                    </div>
                    <p className="text-sm font-semibold text-white truncate">{sim.name}</p>
                    <p className="text-xs text-[#B3B3B3] mt-0.5">Artist</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Artist Bio */}
          {profile?.bio && (
            <section className="max-w-3xl bg-[#181818] rounded-xl p-6">
              <h2 className="text-lg font-bold text-white mb-2">About {displayName}</h2>
              <p className="text-sm text-[#B3B3B3] leading-relaxed">{profile.bio}</p>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
