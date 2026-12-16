import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArtistRef,
  GuestUserData,
  MusicLanguage,
  Track,
  UserPlaylist,
} from '../types/music';
import {
  createEmptyGuestData,
  deleteLocalAudioBlob,
  generateGuestId,
  getActiveGuestId,
  getGuestRegistry,
  loadGuestDataSecure,
  loadGuestDataSync,
  loadLocalAudioBlobUrl,
  permanentlyDeleteGuestData,
  saveGuestDataSecure,
  saveLocalAudioBlob,
  setActiveGuestId,
} from '../services/guestStorage';
import { resolvePlayableStream, resolveYouTubeAudioStream } from '../services/saavnApi';
import { sanitizeText, upgradeToHttpsUrl } from '../utils/security';

interface GuestContextValue {
  guest: GuestUserData | null;
  guestRegistry: string[];
  savedGuestIds: string[];
  isHydratingGuest: boolean;
  showLanguageModal: boolean;
  downloadingIds: Record<string, boolean>;
  setShowLanguageModal: (open: boolean) => void;
  createAndLoginGuest: () => void;
  switchGuest: (guestId: string) => void;
  exportGuestBackupCode: () => string;
  restoreGuestAccount: (input: string) => Promise<{ ok: boolean; message: string }>;
  signOutToWelcome: () => void;
  permanentlyDeleteActiveGuest: () => Promise<void>;
  deleteSavedGuest: (guestId: string) => Promise<void>;
  saveLanguages: (languages: MusicLanguage[]) => void;
  skipLanguages: () => void;
  isLiked: (trackId: string) => boolean;
  toggleLike: (track: Track) => void;
  isDownloaded: (trackId: string) => boolean;
  isDownloading: (trackId: string) => boolean;
  downloadTrackForOffline: (track: Track) => Promise<{ ok: boolean; message: string }>;
  removeDownloadedTrack: (trackId: string) => void;
  isFollowingArtist: (artistId: string, artistName: string) => boolean;
  toggleFollowArtist: (artist: ArtistRef) => void;
  recordRecentlyPlayed: (track: Track) => void;
  createPlaylist: (
    name: string,
    description: string,
    initialTracks?: Track[],
    source?: 'custom' | 'imported'
  ) => UserPlaylist;
  deletePlaylist: (playlistId: string) => void;
  addTrackToPlaylist: (playlistId: string, track: Track) => boolean;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  reorderPlaylistTracks: (playlistId: string, fromIndex: number, toIndex: number) => void;
  reorderLikedSongs: (fromIndex: number, toIndex: number) => void;
  uploadLocalMp3Files: (files: FileList | File[]) => Promise<Track[]>;
  deleteUploadedTrack: (trackId: string) => void;
  resolvePlayableAudioUrl: (track: Track) => Promise<string>;
}

const GuestContext = createContext<GuestContextValue | null>(null);

function sanitizeFilename(input: string): string {
  return input
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function encodeUtf8Base64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function decodeUtf8Base64(b64: string): string {
  const bin = atob(b64.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export const GuestProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialActiveId = getActiveGuestId();
  const initialSyncGuest = initialActiveId ? loadGuestDataSync(initialActiveId) : null;

  const [guest, setGuest] = useState<GuestUserData | null>(initialSyncGuest);
  const [isHydratingGuest, setIsHydratingGuest] = useState<boolean>(
    Boolean(initialActiveId && !initialSyncGuest)
  );
  const [guestRegistry, setGuestRegistry] = useState<string[]>(() => getGuestRegistry());
  const [downloadingIds, setDownloadingIds] = useState<Record<string, boolean>>({});
  const [showLanguageModal, setShowLanguageModal] = useState<boolean>(() => {
    if (!initialSyncGuest) return false;
    return !initialSyncGuest.onboardingCompleted;
  });

  const [blobUrlCache] = useState>(() => new Map());

  const pendingSaveDataRef = useRef<GuestUserData | null>(null);
  const saveDebounceTimerRef = useRef<number | null>(null);
  const saveIdleHandleRef = useRef<number | null>(null);

  const flushPendingEncryptedSave = useCallback(() => {
    if (saveDebounceTimerRef.current !== null) {
      window.clearTimeout(saveDebounceTimerRef.current);
      saveDebounceTimerRef.current = null;
    }
    if (saveIdleHandleRef.current !== null && 'cancelIdleCallback' in window) {
      (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(
        saveIdleHandleRef.current
      );
      saveIdleHandleRef.current = null;
    }
    const payload = pendingSaveDataRef.current;
    if (payload) {
      pendingSaveDataRef.current = null;
      void saveGuestDataSecure(payload);
    }
  }, []);

  const scheduleEncryptedSave = useCallback((next: GuestUserData) => {
    pendingSaveDataRef.current = next;
    if (saveDebounceTimerRef.current !== null) {
      window.clearTimeout(saveDebounceTimerRef.current);
    }
    saveDebounceTimerRef.current = window.setTimeout(() => {
      saveDebounceTimerRef.current = null;
      const runSave = () => {
        saveIdleHandleRef.current = null;
        const payload = pendingSaveDataRef.current;
        if (payload) {
          pendingSaveDataRef.current = null;
          void saveGuestDataSecure(payload);
        }
      };
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        saveIdleHandleRef.current = (
          window as unknown as {
            requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
          }
        ).requestIdleCallback(runSave, { timeout: 1000 });
      } else {
        runSave();
      }
    }, 400);
  }, []);

  useEffect(() => {
    const onHide = () => flushPendingEncryptedSave();
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onHide);
      flushPendingEncryptedSave();
    };
  }, [flushPendingEncryptedSave]);

  useEffect(() => {
    const activeId = getActiveGuestId();
    if (!activeId) {
      setIsHydratingGuest(false);
      return;
    }

    let cancelled = false;
    loadGuestDataSecure(activeId)
      .then(({ data }) => {
        if (cancelled) return;
        setGuest(data);
        setGuestRegistry(getGuestRegistry());
        setShowLanguageModal(!data.onboardingCompleted);
      })
      .finally(() => {
        if (!cancelled) setIsHydratingGuest(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const updateGuest = useCallback(
    (updater: (prev: GuestUserData) => GuestUserData) => {
      setGuest((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        scheduleEncryptedSave(next);
        return next;
      });
    },
    [scheduleEncryptedSave]
  );

  const likedIdSet = useMemo(
    () => new Set((guest?.likedSongs || []).map((t) => t.id)),
    [guest?.likedSongs]
  );
  const downloadedIdSet = useMemo(
    () => new Set((guest?.downloadedTracks || []).map((t) => t.id)),
    [guest?.downloadedTracks]
  );

  useEffect(() => {
    setGuestRegistry(getGuestRegistry());
  }, [guest?.guestId]);

  const createAndLoginGuest = useCallback(() => {
    const newId = generateGuestId();
    const fresh = createEmptyGuestData(newId);
    setActiveGuestId(newId);
    setGuest(fresh);
    setGuestRegistry(getGuestRegistry());
    setShowLanguageModal(true);
    void saveGuestDataSecure(fresh);
  }, []);

  const switchGuest = useCallback((guestId: string) => {
    setActiveGuestId(guestId);
    setIsHydratingGuest(true);
    void loadGuestDataSecure(guestId)
      .then(({ data }) => {
        setGuest(data);
        setGuestRegistry(getGuestRegistry());
        setShowLanguageModal(!data.onboardingCompleted);
      })
      .finally(() => {
        setIsHydratingGuest(false);
      });
  }, []);

  const exportGuestBackupCode = useCallback((): string => {
    if (!guest) return '';
    const portablePayload = {
      v: 1,
      guestId: guest.guestId,
      languages: guest.languages,
      onboardingCompleted: true,
      likedSongs: guest.likedSongs.slice(0, 200),
      playlists: guest.playlists.slice(0, 40),
      followedArtists: guest.followedArtists.slice(0, 100),
      recentlyPlayed: guest.recentlyPlayed.slice(0, 30),
    };
    return `SWB1_${encodeUtf8Base64(JSON.stringify(portablePayload))}`;
  }, [guest]);

  const restoreGuestAccount = useCallback(
    async (rawInput: string): Promise<{ ok: boolean; message: string }> => {
      const cleaned = rawInput.trim();
      if (!cleaned) {
        return { ok: false, message: 'Enter your old Guest ID (e.g. Guest_#9095E2) or Backup Code.' };
      }

      // Case 1: Full portable backup code (`SWB1_...`)
      if (cleaned.startsWith('SWB1_')) {
        try {
          const decoded = JSON.parse(decodeUtf8Base64(cleaned.slice(5)));
          const targetId =
            typeof decoded?.guestId === 'string' && /^Guest_#[A-Za-z0-9]{4,12}$/i.test(decoded.guestId)
              ? decoded.guestId
              : generateGuestId();
          const base = createEmptyGuestData(targetId);
          const restored: GuestUserData = {
            ...base,
            guestId: targetId,
            languages: Array.isArray(decoded?.languages) ? decoded.languages : [],
            onboardingCompleted: true,
            likedSongs: Array.isArray(decoded?.likedSongs) ? decoded.likedSongs : [],
            playlists: Array.isArray(decoded?.playlists) ? decoded.playlists : [],
            followedArtists: Array.isArray(decoded?.followedArtists) ? decoded.followedArtists : [],
            recentlyPlayed: Array.isArray(decoded?.recentlyPlayed) ? decoded.recentlyPlayed : [],
          };
          setActiveGuestId(targetId);
          setGuest(restored);
          await saveGuestDataSecure(restored);
          setGuestRegistry(getGuestRegistry());
          setShowLanguageModal(false);
          return {
            ok: true,
            message: `Restored ${targetId} (${restored.likedSongs.length} liked, ${restored.playlists.length} playlists)`,
          };
        } catch {
          return { ok: false, message: 'Invalid backup code. Please copy the full SWB1_ code.' };
        }
      }

      // Case 2: Old Guest ID (`Guest_#9095E2` or `#9095E2` or `9095E2`)
      let normalizedId = cleaned;
      if (/^#?[0-9a-fA-F]{6}$/.test(cleaned)) {
        normalizedId = `Guest_#${cleaned.replace(/^#/, '').toUpperCase()}`;
      } else if (/^guest_#?[0-9a-zA-Z]{4,12}$/i.test(cleaned)) {
        const suffix = cleaned.replace(/^guest_#?/i, '').toUpperCase();
        normalizedId = `Guest_#${suffix}`;
      }

      if (!/^Guest_#[0-9A-Z]{4,12}$/.test(normalizedId)) {
        return {
          ok: false,
          message: 'Enter a valid Guest ID like Guest_#9095E2 or a Backup Code.',
        };
      }

      // Check if existing vault exists on device first
      const existingSync = loadGuestDataSync(normalizedId);
      if (existingSync) {
        setActiveGuestId(normalizedId);
        setGuest(existingSync);
        setGuestRegistry(getGuestRegistry());
        setShowLanguageModal(false);
        return {
          ok: true,
          message: `Switched to ${normalizedId} (${existingSync.likedSongs.length} liked, ${existingSync.playlists.length} playlists)`,
        };
      }

      try {
        const { data } = await loadGuestDataSecure(normalizedId);
        const hasExistingData =
          data.likedSongs.length > 0 ||
          data.playlists.length > 0 ||
          data.followedArtists.length > 0;
        const readyProfile: GuestUserData = {
          ...data,
          guestId: normalizedId,
          onboardingCompleted: true,
        };
        setActiveGuestId(normalizedId);
        setGuest(readyProfile);
        await saveGuestDataSecure(readyProfile);
        setGuestRegistry(getGuestRegistry());
        setShowLanguageModal(false);
        return {
          ok: true,
          message: hasExistingData
            ? `Restored ${normalizedId} with all saved data!`
            : `Activated ${normalizedId}! Paste a Backup Code anytime to import playlists.`,
        };
      } catch {
        const fresh = { ...createEmptyGuestData(normalizedId), onboardingCompleted: true };
        setActiveGuestId(normalizedId);
        setGuest(fresh);
        await saveGuestDataSecure(fresh);
        setGuestRegistry(getGuestRegistry());
        setShowLanguageModal(false);
        return {
          ok: true,
          message: `Activated ${normalizedId}!`,
        };
      }
    },
    []
  );

  const signOutToWelcome = useCallback(() => {
    setActiveGuestId(null);
    setGuest(null);
    setShowLanguageModal(false);
    setGuestRegistry(getGuestRegistry());
  }, []);

  const revokeGuestBlobUrls = useCallback(
    (guestId: string) => {
      const prefix = `${guestId}::`;
      for (const [key, url] of blobUrlCache.entries()) {
        if (key.startsWith(prefix)) {
          try {
            URL.revokeObjectURL(url);
          } catch {}
          blobUrlCache.delete(key);
        }
      }
    },
    [blobUrlCache]
  );

  const permanentlyDeleteActiveGuest = useCallback(async () => {
    const activeId = guest?.guestId || getActiveGuestId();
    if (!activeId) return;
    revokeGuestBlobUrls(activeId);
    await permanentlyDeleteGuestData(activeId);
    setGuest(null);
    setShowLanguageModal(false);
    setGuestRegistry(getGuestRegistry());
  }, [guest?.guestId, revokeGuestBlobUrls]);

  const deleteSavedGuest = useCallback(
    async (guestId: string) => {
      revokeGuestBlobUrls(guestId);
      await permanentlyDeleteGuestData(guestId);
      if (guest?.guestId === guestId) {
        setGuest(null);
        setShowLanguageModal(false);
      }
      setGuestRegistry(getGuestRegistry());
    },
    [guest?.guestId, revokeGuestBlobUrls]
  );

  const saveLanguages = useCallback(
    (languages: MusicLanguage[]) => {
      updateGuest((prev) => ({
        ...prev,
        languages,
        onboardingCompleted: true,
      }));
      setShowLanguageModal(false);
    },
    [updateGuest]
  );

  const skipLanguages = useCallback(() => {
    updateGuest((prev) => ({
      ...prev,
      onboardingCompleted: true,
    }));
    setShowLanguageModal(false);
  }, [updateGuest]);

  const isLiked = useCallback(
    (trackId: string) => likedIdSet.has(trackId),
    [likedIdSet]
  );

  const toggleLike = useCallback(
    (track: Track) => {
      updateGuest((prev) => {
        const exists = prev.likedSongs.some((t) => t.id === track.id);
        return {
          ...prev,
          likedSongs: exists
            ? prev.likedSongs.filter((t) => t.id !== track.id)
            : [track, ...prev.likedSongs],
        };
      });
    },
    [updateGuest]
  );

  const isDownloaded = useCallback(
    (trackId: string) => downloadedIdSet.has(trackId),
    [downloadedIdSet]
  );

  const isDownloading = useCallback(
    (trackId: string) => Boolean(downloadingIds[trackId]),
    [downloadingIds]
  );

  const downloadTrackForOffline = useCallback(
    async (track: Track): Promise<{ ok: boolean; message: string }> => {
      if (!guest) return { ok: false, message: 'No active Guest session' };
      if (downloadingIds[track.id]) {
        return { ok: false, message: 'Download already in progress' };
      }

      const offlineKey = `dl_${track.id}`;
      setDownloadingIds((prev) => ({ ...prev, [track.id]: true }));

      try {
        let blob: Blob | null = null;
        let resolvedUrl = track.audioUrlHigh || track.audioUrl || track.audioUrlSaver || '';
        let resolvedQuality = track.qualityLabel;

        if (track.isLocal && track.localFileKey) {
          const existingUrl = await loadLocalAudioBlobUrl(guest.guestId, track.localFileKey);
          if (existingUrl) {
            const res = await fetch(existingUrl);
            blob = await res.blob();
          }
        } else {
          if (!resolvedUrl || track.needsResolve) {
            const resolved = await resolvePlayableStream(track, 'high');
            resolvedUrl = resolved.url;
            resolvedQuality = resolved.qualityLabel;
            if (!resolvedUrl && resolved.youtubeVideoId) {
              const directYt = await resolveYouTubeAudioStream(resolved.youtubeVideoId);
              if (directYt) resolvedUrl = directYt;
            }
            if (!resolvedUrl) {
              return {
                ok: false,
                message:
                  'Direct MP3 download unavailable for embed-only stream. Full streaming is still available.',
              };
            }
          }
          resolvedUrl = upgradeToHttpsUrl(resolvedUrl);
          if (!resolvedUrl) {
            throw new Error('Audio URL unavailable');
          }
          const res = await fetch(resolvedUrl);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          blob = await res.blob();
        }

        if (!blob) throw new Error('Empty audio payload');

        await saveLocalAudioBlob(guest.guestId, offlineKey, blob);
        const blobUrl = URL.createObjectURL(blob);
        blobUrlCache.set(`${guest.guestId}::${offlineKey}`, blobUrl);

        const primaryArtist = track.artists[0]?.name || track.artistText || 'Unknown Artist';
        const fileName = `${sanitizeFilename(track.title)} - ${sanitizeFilename(primaryArtist)}.mp3`;
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fileName;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        const savedTrack: Track = {
          ...track,
          audioUrl: resolvedUrl || track.audioUrl,
          audioUrlHigh: resolvedUrl || track.audioUrlHigh,
          qualityLabel: resolvedQuality || track.qualityLabel,
          needsResolve: false,
          offlineFileKey: offlineKey,
          downloadedAt: Date.now(),
        };

        updateGuest((prev) => ({
          ...prev,
          downloadedTracks: [
            savedTrack,
            ...prev.downloadedTracks.filter((t) => t.id !== track.id),
          ],
        }));

        return { ok: true, message: `Downloaded “${track.title}” for offline playback` };
      } catch {
        return {
          ok: false,
          message: 'Could not download this track right now. Please try again.',
        };
      } finally {
        setDownloadingIds((prev) => {
          const next = { ...prev };
          delete next[track.id];
          return next;
        });
      }
    },
    [guest, downloadingIds, blobUrlCache, updateGuest]
  );

  const removeDownloadedTrack = useCallback(
    (trackId: string) => {
      if (!guest) return;
      const target = guest.downloadedTracks.find((t) => t.id === trackId);
      const key = target?.offlineFileKey || `dl_${trackId}`;
      void deleteLocalAudioBlob(guest.guestId, key);
      blobUrlCache.delete(`${guest.guestId}::${key}`);
      updateGuest((prev) => ({
        ...prev,
        downloadedTracks: prev.downloadedTracks.filter((t) => t.id !== trackId),
      }));
    },
    [guest, blobUrlCache, updateGuest]
  );

  const isFollowingArtist = useCallback(
    (artistId: string, artistName: string) => {
      if (!guest) return false;
      const lower = artistName.toLowerCase();
      return guest.followedArtists.some(
        (a) => a.id === artistId || a.name.toLowerCase() === lower
      );
    },
    [guest]
  );

  const toggleFollowArtist = useCallback(
    (artist: ArtistRef) => {
      updateGuest((prev) => {
        const lower = artist.name.toLowerCase();
        const exists = prev.followedArtists.some(
          (a) => a.id === artist.id || a.name.toLowerCase() === lower
        );
        return {
          ...prev,
          followedArtists: exists
            ? prev.followedArtists.filter(
                (a) => a.id !== artist.id && a.name.toLowerCase() !== lower
              )
            : [artist, ...prev.followedArtists],
        };
      });
    },
    [updateGuest]
  );

  const recordRecentlyPlayed = useCallback(
    (track: Track) => {
      updateGuest((prev) => {
        const filtered = prev.recentlyPlayed.filter((t) => t.id !== track.id);
        const existingEntry = prev.playCounts[track.id];
        const nextPlayCounts = {
          ...prev.playCounts,
          [track.id]: {
            track,
            count: (existingEntry?.count || 0) + 1,
            lastPlayed: Date.now(),
          },
        };
        return {
          ...prev,
          recentlyPlayed: [track, ...filtered].slice(0, 50),
          playCounts: nextPlayCounts,
        };
      });
    },
    [updateGuest]
  );

  const createPlaylist = useCallback(
    (
      name: string,
      description: string,
      initialTracks: Track[] = [],
      source: 'custom' | 'imported' = 'custom'
    ): UserPlaylist => {
      const playlist: UserPlaylist = {
        id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: sanitizeText(name, 100) || 'My Playlist',
        description: sanitizeText(description, 350),
        coverImage: upgradeToHttpsUrl(initialTracks[0]?.image) || undefined,
        tracks: initialTracks,
        createdAt: Date.now(),
        source,
      };
      updateGuest((prev) => ({
        ...prev,
        playlists: [playlist, ...prev.playlists],
      }));
      return playlist;
    },
    [updateGuest]
  );

  const deletePlaylist = useCallback(
    (playlistId: string) => {
      updateGuest((prev) => ({
        ...prev,
        playlists: prev.playlists.filter((p) => p.id !== playlistId),
      }));
    },
    [updateGuest]
  );

  const addTrackToPlaylist = useCallback(
    (playlistId: string, track: Track): boolean => {
      let added = false;
      updateGuest((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (pl.tracks.some((t) => t.id === track.id)) return pl;
          added = true;
          const nextTracks = [...pl.tracks, track];
          return {
            ...pl,
            coverImage: pl.coverImage || track.image,
            tracks: nextTracks,
          };
        }),
      }));
      return added;
    },
    [updateGuest]
  );

  const removeTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      updateGuest((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) => {
          if (pl.id !== playlistId) return pl;
          return {
            ...pl,
            tracks: pl.tracks.filter((t) => t.id !== trackId),
          };
        }),
      }));
    },
    [updateGuest]
  );

  const reorderPlaylistTracks = useCallback(
    (playlistId: string, fromIndex: number, toIndex: number) => {
      updateGuest((prev) => ({
        ...prev,
        playlists: prev.playlists.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (
            fromIndex === toIndex ||
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= pl.tracks.length ||
            toIndex >= pl.tracks.length
          ) {
            return pl;
          }
          const nextTracks = [...pl.tracks];
          const [moved] = nextTracks.splice(fromIndex, 1);
          nextTracks.splice(toIndex, 0, moved);
          return { ...pl, tracks: nextTracks };
        }),
      }));
    },
    [updateGuest]
  );

  const reorderLikedSongs = useCallback(
    (fromIndex: number, toIndex: number) => {
      updateGuest((prev) => {
        if (
          fromIndex === toIndex ||
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= prev.likedSongs.length ||
          toIndex >= prev.likedSongs.length
        ) {
          return prev;
        }
        const nextLiked = [...prev.likedSongs];
        const [moved] = nextLiked.splice(fromIndex, 1);
        nextLiked.splice(toIndex, 0, moved);
        return { ...prev, likedSongs: nextLiked };
      });
    },
    [updateGuest]
  );

  const readAudioDuration = (objectUrl: string): Promise<number> => {
    return new Promise((resolve) => {
      const audio = new Audio();
      audio.preload = 'metadata';
      audio.src = objectUrl;
      audio.onloadedmetadata = () => {
        resolve(Number.isFinite(audio.duration) ? Math.round(audio.duration) : 0);
      };
      audio.onerror = () => resolve(0);
    });
  };

  const uploadLocalMp3Files = useCallback(
    async (files: FileList | File[]): Promise<Track[]> => {
      if (!guest) return [];
      const arr = Array.from(files).filter(
        (f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(f.name)
      );
      const created: Track[] = [];

      for (const file of arr) {
        const fileKey = `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const objectUrl = URL.createObjectURL(file);
        blobUrlCache.set(`${guest.guestId}::${fileKey}`, objectUrl);

        await saveLocalAudioBlob(guest.guestId, fileKey, file);
        const duration = await readAudioDuration(objectUrl);

        const cleanFileName = sanitizeText(
          file.name.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' '),
          160
        );
        let title = cleanFileName || 'Local Audio Track';
        let artistName = 'Local Upload';
        if (cleanFileName.includes(' - ')) {
          const parts = cleanFileName.split(' - ');
          artistName = sanitizeText(parts[0], 100) || 'Local Upload';
          title = sanitizeText(parts.slice(1).join(' - '), 160) || cleanFileName;
        }

        created.push({
          id: fileKey,
          title,
          album: 'Local Audio Library',
          artists: [{ id: `name:${artistName.toLowerCase()}`, name: artistName }],
          artistText: artistName,
          duration,
          image: '',
          audioUrl: objectUrl,
          language: 'Local',
          isLocal: true,
          localFileKey: fileKey,
        });
      }

      if (created.length > 0) {
        updateGuest((prev) => ({
          ...prev,
          uploadedTracks: [...created, ...prev.uploadedTracks],
        }));
      }

      return created;
    },
    [guest, blobUrlCache, updateGuest]
  );

  const deleteUploadedTrack = useCallback(
    (trackId: string) => {
      if (!guest) return;
      const target = guest.uploadedTracks.find((t) => t.id === trackId);
      if (target?.localFileKey) {
        void deleteLocalAudioBlob(guest.guestId, target.localFileKey);
      }
      updateGuest((prev) => ({
        ...prev,
        uploadedTracks: prev.uploadedTracks.filter((t) => t.id !== trackId),
        likedSongs: prev.likedSongs.filter((t) => t.id !== trackId),
      }));
    },
    [guest, updateGuest]
  );

  const resolvePlayableAudioUrl = useCallback(
    async (track: Track): Promise<string> => {
      if (!guest) return track.audioUrl;

      if (track.isLocal && track.localFileKey) {
        const cacheKey = `${guest.guestId}::${track.localFileKey}`;
        const cached = blobUrlCache.get(cacheKey);
        if (cached) return cached;
        const restored = await loadLocalAudioBlobUrl(guest.guestId, track.localFileKey);
        if (restored) {
          blobUrlCache.set(cacheKey, restored);
          return restored;
        }
        return track.audioUrl;
      }

      const downloadedEntry = guest.downloadedTracks.find((t) => t.id === track.id);
      const offlineKey = track.offlineFileKey || downloadedEntry?.offlineFileKey;
      if (offlineKey) {
        const cacheKey = `${guest.guestId}::${offlineKey}`;
        const cached = blobUrlCache.get(cacheKey);
        if (cached) return cached;
        const restored = await loadLocalAudioBlobUrl(guest.guestId, offlineKey);
        if (restored) {
          blobUrlCache.set(cacheKey, restored);
          return restored;
        }
      }

      return track.audioUrl;
    },
    [guest, blobUrlCache]
  );

  const contextValue = useMemo<GuestContextValue>(
    () => ({
      guest,
      guestRegistry,
      savedGuestIds: guestRegistry,
      isHydratingGuest,
      showLanguageModal,
      downloadingIds,
      setShowLanguageModal,
      createAndLoginGuest,
      switchGuest,
      exportGuestBackupCode,
      restoreGuestAccount,
      signOutToWelcome,
      permanentlyDeleteActiveGuest,
      deleteSavedGuest,
      saveLanguages,
      skipLanguages,
      isLiked,
      toggleLike,
      isDownloaded,
      isDownloading,
      downloadTrackForOffline,
      removeDownloadedTrack,
      isFollowingArtist,
      toggleFollowArtist,
      recordRecentlyPlayed,
      createPlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      reorderPlaylistTracks,
      reorderLikedSongs,
      uploadLocalMp3Files,
      deleteUploadedTrack,
      resolvePlayableAudioUrl,
    }),
    [
      guest,
      guestRegistry,
      isHydratingGuest,
      showLanguageModal,
      downloadingIds,
      createAndLoginGuest,
      switchGuest,
      exportGuestBackupCode,
      restoreGuestAccount,
      signOutToWelcome,
      permanentlyDeleteActiveGuest,
      deleteSavedGuest,
      saveLanguages,
      skipLanguages,
      isLiked,
      toggleLike,
      isDownloaded,
      isDownloading,
      downloadTrackForOffline,
      removeDownloadedTrack,
      isFollowingArtist,
      toggleFollowArtist,
      recordRecentlyPlayed,
      createPlaylist,
      deletePlaylist,
      addTrackToPlaylist,
      removeTrackFromPlaylist,
      reorderPlaylistTracks,
      reorderLikedSongs,
      uploadLocalMp3Files,
      deleteUploadedTrack,
      resolvePlayableAudioUrl,
    ]
  );

  return <GuestContext.Provider value={contextValue}>{children}</GuestContext.Provider>;
};

export function useGuest(): GuestContextValue {
  const ctx = useContext(GuestContext);
  if (!ctx) throw new Error('useGuest must be used inside GuestProvider');
  return ctx;
}
