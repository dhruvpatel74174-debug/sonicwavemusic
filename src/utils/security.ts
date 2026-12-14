import {
  ALL_MUSIC_LANGUAGES,
  ArtistRef,
  GuestUserData,
  MusicLanguage,
  Track,
  UserPlaylist,
} from '../types/music';

const NAMED_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&apos;': "'",
  '&#039;': "'",
  '&#39;': "'",
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
  '&ndash;': '–',
  '&mdash;': '—',
  '&lsquo;': '‘',
  '&rsquo;': '’',
  '&ldquo;': '“',
  '&rdquo;': '”',
  '&hellip;': '…',
};

const VALID_LANGUAGE_SET = new Set<string>(ALL_MUSIC_LANGUAGES);

const TRUSTED_PLAYLIST_HOSTS = new Set<string>([
  'open.spotify.com',
  'spotify.com',
  'www.spotify.com',
  'music.youtube.com',
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'jiosaavn.com',
  'www.jiosaavn.com',
  'saavn.com',
  'www.saavn.com',
]);

const PRIVATE_OR_LOCAL_HOST_REGEX =
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|\[?::1\]?|\[?fe80:.*\]?|\[?fc00:.*\]?|\[?fd[0-9a-f]{2}:.*\]?)$/i;

/**
 * Decodes safe HTML entities without DOM injection.
 */
function decodeSafeEntities(input: string): string {
  let decoded = input;
  for (let pass = 0; pass < 2; pass++) {
    const next = decoded
      .replace(/&#(\d+);/g, (_, dec) => {
        const code = Number.parseInt(dec, 10);
        if (!Number.isFinite(code) || code < 32 || code > 0x10ffff) return '';
        return String.fromCodePoint(code);
      })
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const code = Number.parseInt(hex, 16);
        if (!Number.isFinite(code) || code < 32 || code > 0x10ffff) return '';
        return String.fromCodePoint(code);
      })
      .replace(/&[a-zA-Z0-9#]+;/g, (entity) => NAMED_ENTITIES[entity] ?? entity);

    if (next === decoded) break;
    decoded = next;
  }
  return decoded;
}

/**
 * Uses browser DOMParser text-only extraction when available to guarantee
 * zero HTML/script injection while cleanly decoding text content.
 */
function extractTextViaDomParser(input: string): string {
  if (typeof DOMParser !== 'undefined') {
    try {
      const preStripped = input
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ');
      const doc = new DOMParser().parseFromString(preStripped, 'text/html');
      return doc.body?.textContent ?? '';
    } catch {
      // Fallback to entity decoder below
    }
  }
  return decodeSafeEntities(input);
}

/**
 * Strict XSS & Input Sanitizer:
 * Uses DOMParser text-only extraction, strips <script>/<style> blocks and HTML tags,
 * neutralizes dangerous URI schemes, removes control characters, and bounds length.
 */
export function sanitizeText(input: unknown, maxLength = 300): string {
  if (input === null || input === undefined) return '';
  const raw = typeof input === 'string' ? input : String(input);
  if (!raw) return '';

  const extracted = extractTextViaDomParser(raw);
  const decoded = decodeSafeEntities(extracted);
  const cleaned = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\b(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned.length > maxLength ? cleaned.slice(0, maxLength).trim() : cleaned;
}

/**
 * Sanitizes multi-line text (e.g., pasted playlist lines, CSV files, or plain lyrics)
 * via DOMParser text-only extraction while preserving clean line breaks.
 */
export function sanitizeMultilineText(input: unknown, maxLength = 25000): string {
  if (input === null || input === undefined) return '';
  const raw = typeof input === 'string' ? input : String(input);
  if (!raw) return '';

  const bounded = raw.length > maxLength ? raw.slice(0, maxLength) : raw;
  const lineSafe = bounded.replace(/\r\n/g, '\n').replace(/<br\s*\/?>/gi, '\n');
  const extracted = extractTextViaDomParser(lineSafe);
  return extracted
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\b(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/[<>]/g, '');
}

/**
 * Upgrades http:// image and audio URLs to https:// and rejects unsafe schemes
 * or private/loopback addresses.
 */
export function upgradeToHttpsUrl(url: unknown, allowBlob = false): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  if (allowBlob && trimmed.startsWith('blob:')) {
    return trimmed;
  }

  let candidate = trimmed;
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (/^http:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'https://');
  }

  if (!/^https:\/\//i.test(candidate)) {
    return '';
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password) return '';
    if (PRIVATE_OR_LOCAL_HOST_REGEX.test(parsed.hostname)) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export interface PlaylistUrlValidationResult {
  valid: boolean;
  platform?: 'spotify' | 'youtube' | 'jiosaavn';
  normalizedUrl?: string;
  error?: string;
}

/**
 * Strictly validates playlist import URLs against our trusted domain allowlist
 * (open.spotify.com, music.youtube.com, youtube.com, youtu.be, jiosaavn.com, saavn.com)
 * and rejects non-HTTPS or untrusted domains.
 */
export function validateTrustedPlaylistUrl(rawInput: string): PlaylistUrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'Paste a Spotify, YouTube Music, or JioSaavn playlist URL.' };
  }

  // Allow pure numeric JioSaavn playlist IDs
  if (/^\d{6,16}$/.test(trimmed)) {
    return { valid: true, platform: 'jiosaavn', normalizedUrl: trimmed };
  }

  if (/^(javascript|data|vbscript|file|ftp):/i.test(trimmed)) {
    return { valid: false, error: 'Unsupported link format. Please use an HTTPS playlist link.' };
  }

  if (!/^https:\/\//i.test(trimmed)) {
    return {
      valid: false,
      error:
        'Only secure https:// links from Spotify, YouTube Music, or JioSaavn are supported.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Please enter a valid https:// playlist URL.' };
  }

  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return { valid: false, error: 'Please enter a valid https:// playlist URL.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_OR_LOCAL_HOST_REGEX.test(host) || !TRUSTED_PLAYLIST_HOSTS.has(host)) {
    return {
      valid: false,
      error:
        'Only trusted playlist links from open.spotify.com, music.youtube.com, youtube.com, youtu.be, or jiosaavn.com are allowed.',
    };
  }

  if (host.includes('spotify.com')) {
    return { valid: true, platform: 'spotify', normalizedUrl: parsed.toString() };
  }
  if (host.includes('youtube.com') || host === 'youtu.be') {
    return { valid: true, platform: 'youtube', normalizedUrl: parsed.toString() };
  }
  return { valid: true, platform: 'jiosaavn', normalizedUrl: parsed.toString() };
}

/**
 * Strictly validates an optional Owner Security Alert Webhook URL.
 * Allows ONLY official HTTPS Discord webhooks or Telegram Bot API sendMessage endpoints
 * to prevent arbitrary outbound requests or private-network access.
 */
export function validateOwnerWebhookUrl(rawInput: string): {
  valid: boolean;
  provider?: 'discord' | 'telegram';
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: true, normalizedUrl: '' };
  }
  if (!/^https:\/\//i.test(trimmed)) {
    return { valid: false, error: 'Webhook URL must start with https://' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Invalid HTTPS webhook URL format.' };
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    return { valid: false, error: 'Invalid HTTPS webhook URL.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_OR_LOCAL_HOST_REGEX.test(host)) {
    return { valid: false, error: 'Private or local addresses are not allowed.' };
  }

  if (
    (host === 'discord.com' || host === 'discordapp.com' || host === 'ptb.discord.com' || host === 'canary.discord.com') &&
    /^\/api\/(?:v\d+\/)?webhooks\/\d+\/[a-zA-Z0-9_-]+/.test(parsed.pathname)
  ) {
    return { valid: true, provider: 'discord', normalizedUrl: parsed.toString() };
  }

  if (host === 'api.telegram.org' && /^\/bot[0-9]+:[a-zA-Z0-9_-]+\/sendMessage$/i.test(parsed.pathname)) {
    return { valid: true, provider: 'telegram', normalizedUrl: parsed.toString() };
  }

  return {
    valid: false,
    error:
      'Only official Discord webhook URLs (https://discord.com/api/webhooks/...) or Telegram Bot API URLs (https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=...) are allowed.',
  };
}

/**
 * Strict Guest ID validator so corrupted keys or prototype strings can never cross Guest sessions.
 */
export function isValidGuestId(value: unknown): value is string {
  return typeof value === 'string' && /^Guest_#[A-Z0-9]{4,12}$/.test(value.trim());
}

export function sanitizeArtistRef(raw: unknown): ArtistRef | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = sanitizeText(obj.name, 140);
  if (!name) return null;
  const idRaw = sanitizeText(obj.id, 140);
  const id = idRaw || `name:${name.toLowerCase()}`;
  const image = upgradeToHttpsUrl(obj.image);
  return { id, name, ...(image ? { image } : {}) };
}

export function sanitizeTrack(raw: unknown): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = sanitizeText(obj.id, 160);
  const title = sanitizeText(obj.title, 200);
  if (!id || !title) return null;

  const isLocal = Boolean(obj.isLocal);
  const rawArtists = Array.isArray(obj.artists) ? obj.artists : [];
  const artists = rawArtists
    .map(sanitizeArtistRef)
    .filter((a): a is ArtistRef => a !== null);

  const artistText =
    sanitizeText(obj.artistText, 240) ||
    artists.map((a) => a.name).join(', ') ||
    'Unknown Artist';

  const safeArtists: ArtistRef[] =
    artists.length > 0 ? artists : [{ id: `name:${artistText.toLowerCase()}`, name: artistText }];

  const duration =
    typeof obj.duration === 'number' && Number.isFinite(obj.duration) && obj.duration >= 0
      ? Math.round(obj.duration)
      : 0;

  const playCount =
    typeof obj.playCount === 'number' && Number.isFinite(obj.playCount) && obj.playCount >= 0
      ? Math.round(obj.playCount)
      : undefined;

  const videoIdRaw = typeof obj.videoId === 'string' ? obj.videoId.trim() : '';
  const videoId = /^[a-zA-Z0-9_-]{11}$/.test(videoIdRaw) ? videoIdRaw : undefined;

  const source =
    obj.source === 'saavn' ||
    obj.source === 'youtube' ||
    obj.source === 'itunes' ||
    obj.source === 'deezer' ||
    obj.source === 'local'
      ? obj.source
      : undefined;

  const qualityLabel =
    obj.qualityLabel === '320kbps' || obj.qualityLabel === 'HQ Stream'
      ? obj.qualityLabel
      : undefined;

  const fallbackAudioUrls = Array.isArray(obj.fallbackAudioUrls)
    ? obj.fallbackAudioUrls
        .map((u) => upgradeToHttpsUrl(u, isLocal))
        .filter((u): u is string => Boolean(u))
        .slice(0, 6)
    : undefined;

  return {
    id,
    title,
    album: sanitizeText(obj.album, 200) || title,
    albumId: obj.albumId ? sanitizeText(obj.albumId, 120) : undefined,
    artists: safeArtists,
    artistText,
    duration,
    image: upgradeToHttpsUrl(obj.image),
    audioUrl: upgradeToHttpsUrl(obj.audioUrl, isLocal),
    audioUrlHigh: upgradeToHttpsUrl(obj.audioUrlHigh, isLocal) || undefined,
    audioUrlSaver: upgradeToHttpsUrl(obj.audioUrlSaver, isLocal) || undefined,
    fallbackAudioUrls,
    localizedSubtitle: obj.localizedSubtitle ? sanitizeText(obj.localizedSubtitle, 160) : undefined,
    previewUrl: upgradeToHttpsUrl(obj.previewUrl) || undefined,
    year: obj.year ? sanitizeText(obj.year, 10) : undefined,
    releaseDate: obj.releaseDate ? sanitizeText(obj.releaseDate, 40) : undefined,
    language: obj.language ? sanitizeText(obj.language, 60) : undefined,
    playCount,
    explicit: Boolean(obj.explicit),
    isLocal,
    localFileKey: obj.localFileKey ? sanitizeText(obj.localFileKey, 120) : undefined,
    offlineFileKey: obj.offlineFileKey ? sanitizeText(obj.offlineFileKey, 120) : undefined,
    downloadedAt:
      typeof obj.downloadedAt === 'number' && Number.isFinite(obj.downloadedAt)
        ? obj.downloadedAt
        : undefined,
    source,
    qualityLabel,
    videoId,
    needsResolve: Boolean(obj.needsResolve),
    itunesVerified: Boolean(obj.itunesVerified),
  };
}

export function sanitizePlaylist(raw: unknown): UserPlaylist | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = sanitizeText(obj.id, 120);
  const name = sanitizeText(obj.name, 120);
  if (!id || !name) return null;

  const tracks = Array.isArray(obj.tracks)
    ? obj.tracks.map(sanitizeTrack).filter((t): t is Track => t !== null)
    : [];

  return {
    id,
    name,
    description: sanitizeText(obj.description, 400),
    coverImage: upgradeToHttpsUrl(obj.coverImage) || tracks[0]?.image || undefined,
    tracks,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now(),
    source: obj.source === 'imported' ? 'imported' : 'custom',
  };
}

/**
 * Schema-validates and sanitizes persisted GuestUserData from localStorage.
 * Ensures corrupted data can never crash the app or leak across Guest IDs.
 */
export function validateGuestUserData(raw: unknown, expectedGuestId: string): GuestUserData {
  const base: GuestUserData = {
    guestId: expectedGuestId,
    createdAt: Date.now(),
    onboardingCompleted: false,
    languages: [],
    likedSongs: [],
    playlists: [],
    followedArtists: [],
    recentlyPlayed: [],
    uploadedTracks: [],
    downloadedTracks: [],
    playCounts: {},
  };

  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  // Prevent cross-session contamination if a stored record claims a different Guest ID
  if (typeof obj.guestId === 'string' && obj.guestId !== expectedGuestId) {
    return base;
  }

  const languages = Array.isArray(obj.languages)
    ? obj.languages.filter(
        (l): l is MusicLanguage => typeof l === 'string' && VALID_LANGUAGE_SET.has(l)
      )
    : [];

  const likedSongs = Array.isArray(obj.likedSongs)
    ? obj.likedSongs.map(sanitizeTrack).filter((t): t is Track => t !== null).slice(0, 1000)
    : [];

  const playlists = Array.isArray(obj.playlists)
    ? obj.playlists.map(sanitizePlaylist).filter((p): p is UserPlaylist => p !== null).slice(0, 100)
    : [];

  const followedArtists = Array.isArray(obj.followedArtists)
    ? obj.followedArtists
        .map(sanitizeArtistRef)
        .filter((a): a is ArtistRef => a !== null)
        .slice(0, 500)
    : [];

  const recentlyPlayed = Array.isArray(obj.recentlyPlayed)
    ? obj.recentlyPlayed.map(sanitizeTrack).filter((t): t is Track => t !== null).slice(0, 60)
    : [];

  const uploadedTracks = Array.isArray(obj.uploadedTracks)
    ? obj.uploadedTracks.map(sanitizeTrack).filter((t): t is Track => t !== null).slice(0, 200)
    : [];

  const downloadedTracks = Array.isArray(obj.downloadedTracks)
    ? obj.downloadedTracks.map(sanitizeTrack).filter((t): t is Track => t !== null).slice(0, 500)
    : [];

  const playCounts: GuestUserData['playCounts'] = {};
  if (obj.playCounts && typeof obj.playCounts === 'object' && !Array.isArray(obj.playCounts)) {
    const entries = Object.entries(obj.playCounts as Record<string, unknown>).slice(0, 500);
    for (const [key, val] of entries) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      if (!val || typeof val !== 'object') continue;
      const entryObj = val as Record<string, unknown>;
      const safeTrack = sanitizeTrack(entryObj.track);
      const count =
        typeof entryObj.count === 'number' && Number.isFinite(entryObj.count) && entryObj.count > 0
          ? Math.round(entryObj.count)
          : 0;
      const lastPlayed =
        typeof entryObj.lastPlayed === 'number' && Number.isFinite(entryObj.lastPlayed)
          ? entryObj.lastPlayed
          : Date.now();
      if (safeTrack && count > 0) {
        playCounts[safeTrack.id] = { track: safeTrack, count, lastPlayed };
      }
    }
  }

  return {
    guestId: expectedGuestId,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now(),
    onboardingCompleted: Boolean(obj.onboardingCompleted),
    languages,
    likedSongs,
    playlists,
    followedArtists,
    recentlyPlayed,
    uploadedTracks,
    downloadedTracks,
    playCounts,
  };
}
