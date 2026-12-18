const __psAlbCache = new Map();
import {
  AlbumSummary,
  ArtistProfile,
  ArtistRef,
  AudioQuality,
  CategorySection,
  LANGUAGE_HUB_OPTIONS,
  LanguageHubData,
  LanguageHubId,
  LanguageVersionGroup,
  LyricLine,
  LyricsResult,
  MusicLanguage,
  PredictiveSuggestion,
  RegionFilter,
  Track,
} from '../types/music';
import { decodeHtml, pickGradientColor } from '../utils/format';
import {
  buildSmartQueryPlan,
  computeFuzzyMatchScore,
  computeSmartKeywordTokenMatch,
  detectSearchLanguageIntent,
  inferCanonicalLanguage,
  toPhoneticKey,
} from '../utils/fuzzySearch';
import {
  sanitizeMultilineText,
  sanitizeText,
  upgradeToHttpsUrl,
  validateTrustedPlaylistUrl,
} from '../utils/security';
import { securityMonitor } from './securityMonitor';

const PRIMARY_BASE = 'https://saavn.dev/api';
const FALLBACK_BASE = 'https://saavn.sumit.co/api';

let primaryDownUntil = 0;

function getEdgeApiBase(): string {
  if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
    return window.location.origin;
  }
  return 'https://sonicwavemusic-2b6.pages.dev';
}

interface RawImage {
  quality?: string;
  url?: string;
  link?: string;
}

interface RawDownloadUrl {
  quality?: string;
  url?: string;
  link?: string;
}

interface RawArtist {
  id?: string | number;
  name?: string;
  title?: string;
  image?: RawImage[] | string;
}

interface RawSong {
  id?: string;
  name?: string;
  title?: string;
  album?: { id?: string; name?: string } | string;
  year?: string | number;
  duration?: string | number;
  playCount?: string | number | null;
  language?: string;
  explicitContent?: boolean | number;
  primaryArtists?: string;
  artists?: {
    primary?: RawArtist[];
    featured?: RawArtist[];
    all?: RawArtist[];
  };
  image?: RawImage[] | string;
  downloadUrl?: RawDownloadUrl[];
}

function getBestUrl(items?: Array<{ quality?: string; url?: string; link?: string }> | string): string {
  if (!items) return '';
  if (typeof items === 'string') return upgradeToHttpsUrl(items);
  if (!Array.isArray(items) || items.length === 0) return '';

  const preferredOrder = ['500x500', '320kbps', '160kbps', '150x150', '96kbps', '48kbps', '50x50'];
  for (const q of preferredOrder) {
    const match = items.find((item) => item?.quality === q && (item.url || item.link));
    if (match) return upgradeToHttpsUrl(match.url || match.link || '');
  }

  const last = items[items.length - 1];
  return upgradeToHttpsUrl(last?.url || last?.link || '');
}

function extractArtists(raw: RawSong): ArtistRef[] {
  const seen = new Set<string>();
  const list: ArtistRef[] = [];

  const pushArtist = (artist: RawArtist) => {
    const name = decodeHtml(artist.name || artist.title || '');
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push({
      id: artist.id ? String(artist.id) : `name:${key}`,
      name,
      image: getBestUrl(artist.image),
    });
  };

  if (raw.artists?.primary && raw.artists.primary.length > 0) {
    raw.artists.primary.forEach(pushArtist);
  }
  if (raw.artists?.featured && raw.artists.featured.length > 0) {
    raw.artists.featured.forEach(pushArtist);
  }
  if (list.length === 0 && raw.artists?.all && raw.artists.all.length > 0) {
    raw.artists.all.slice(0, 3).forEach(pushArtist);
  }
  if (list.length === 0 && raw.primaryArtists) {
    decodeHtml(raw.primaryArtists)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((name) => {
        const key = name.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          list.push({ id: `name:${key}`, name });
        }
      });
  }

  if (list.length === 0) {
    list.push({ id: 'name:unknown-artist', name: 'Unknown Artist' });
  }

  return list;
}

function getAudioUrlByQuality(
  items: RawDownloadUrl[] | undefined,
  preferredOrder: string[]
): string {
  if (!Array.isArray(items) || items.length === 0) return '';
  for (const q of preferredOrder) {
    const match = items.find((item) => item?.quality === q && (item.url || item.link));
    if (match) return upgradeToHttpsUrl(match.url || match.link || '');
  }
  const fallback = items[items.length - 1];
  return upgradeToHttpsUrl(fallback?.url || fallback?.link || '');
}

function getAllAudioUrls(items: RawDownloadUrl[] | undefined): string[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const order = ['160kbps', '320kbps', '96kbps', '48kbps'];
  const urls: string[] = [];
  for (const q of order) {
    const match = items.find((item) => item?.quality === q && (item.url || item.link));
    const safe = match ? upgradeToHttpsUrl(match.url || match.link || '') : '';
    if (safe && !urls.includes(safe)) {
      urls.push(safe);
    }
  }
  for (const item of items) {
    const safe = upgradeToHttpsUrl(item?.url || item?.link || '');
    if (safe && !urls.includes(safe)) {
      urls.push(safe);
    }
  }
  return urls;
}

export function normalizeSong(raw: RawSong): Track | null {
  if (!raw || !raw.id) return null;
  const audioUrlHigh = getAudioUrlByQuality(raw.downloadUrl, [
    '320kbps',
    '160kbps',
    '96kbps',
    '48kbps',
  ]);
  const audioUrlSaver = getAudioUrlByQuality(raw.downloadUrl, [
    '160kbps',
    '96kbps',
    '48kbps',
    '320kbps',
  ]);
  const allUrls = getAllAudioUrls(raw.downloadUrl);
    const audioUrl = audioUrlHigh || audioUrlSaver;
  const title = decodeHtml(raw.name || raw.title || 'Untitled');
  const artists = extractArtists(raw);
  const albumName =
    typeof raw.album === 'string'
      ? decodeHtml(raw.album)
      : decodeHtml(raw.album?.name || title);
  const albumId = typeof raw.album === 'object' && raw.album?.id ? String(raw.album.id) : undefined;
  const durationNum =
    typeof raw.duration === 'string' ? Number.parseInt(raw.duration, 10) : Number(raw.duration || 0);
  const playCountNum =
    typeof raw.playCount === 'string'
      ? Number.parseInt(raw.playCount, 10)
      : typeof raw.playCount === 'number'
      ? raw.playCount
      : 0;

  const has320 =
    Array.isArray(raw.downloadUrl) &&
    raw.downloadUrl.some((d) => d?.quality === '320kbps' && Boolean(d.url || d.link));

  return {
    id: String(raw.id),
    title,
    album: albumName || title,
    albumId,
    artists,
    artistText: artists.map((a) => a.name).join(', '),
    duration: Number.isFinite(durationNum) && durationNum > 0 ? durationNum : 0,
    image: getBestUrl(raw.image),
    audioUrl,
    audioUrlHigh: audioUrlHigh || audioUrl,
    audioUrlSaver: audioUrlSaver || audioUrl,
    fallbackAudioUrls: allUrls,
    year: raw.year ? String(raw.year) : undefined,
    language: raw.language ? decodeHtml(raw.language) : undefined,
    playCount: Number.isFinite(playCountNum) ? playCountNum : 0,
    explicit: Boolean(raw.explicitContent),
    source: 'saavn',
    qualityLabel: has320 ? '320kbps' : 'HQ Stream',
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number, noCache = false): Promise<any> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: noCache ? 'no-store' : 'default',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

async function saavnFetch(pathWithQuery: string, noCache = false): Promise<any> {
  const now = Date.now();
  const skipPrimary = now < primaryDownUntil;

  if (!skipPrimary) {
    try {
      const json = await fetchJsonWithTimeout(`${PRIMARY_BASE}${pathWithQuery}`, 2200, noCache);
      if (json && json.success !== false) {
        return json;
      }
    } catch {
      primaryDownUntil = Date.now() + 5 * 60 * 1000;
    }
  }

  const fallbackJson = await fetchJsonWithTimeout(`${FALLBACK_BASE}${pathWithQuery}`, 4500, noCache);
  return fallbackJson;
}

const DERIVATIVE_KEYWORDS = [
  'sped up',
  'speed up',
  'slowed',
  'reverb',
  'lofi',
  'lo-fi',
  '8d',
  'remix',
  'karaoke',
  'instrumental',
  'ringtone',
  'cover',
  'tribute',
  'mashup',
  'nightcore',
  'dj mix',
  'club mix',
  'piano version',
  'guitar version',
  'unplugged',
  'live at',
  'parody',
  'lullaby',
  'chipmunk',
  'whatsapp status',
  'status video',
  'tiktok',
  'shorts',
  'fan made',
  'ai cover',
  '8-bit',
  'music box',
];

const PIPED_MIRRORS = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.r4fo.com',
  'https://pipedapi.leptons.xyz',
] as const;

const INVIDIOUS_MIRRORS = [
  'https://inv.nadeko.net/api/v1',
  'https://invidious.nerdvpn.de/api/v1',
] as const;

const resolvedAudioCache = new Map<
  string,
  {
    playbackMode: 'audio' | 'youtube_iframe';
    audioUrlHigh: string;
    audioUrlSaver: string;
    fallbackUrls: string[];
    youtubeVideoId?: string;
    fallbackVideoIds?: string[];
    qualityLabel: '320kbps' | 'HQ Stream';
  }
>();

function isShortPreviewUrl(url: string): boolean {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('audio-ssl.itunes.apple.com') ||
    lower.includes('mzstatic.com') ||
    lower.includes('cdns-preview-') ||
    lower.includes('dzcdn.net/stream/')
  );
}

function cleanOfficialTitle(raw: string): string {
  return decodeHtml(raw)
    .replace(
      /\s*[\(\[]\s*(official\s*(music\s*)?(video|audio|lyric\s*video|visualizer)|lyric\s*video|lyrics|full\s*(video|audio|song)|audio|hd|4k|hq)\s*[\)\]]/gi,
      ''
    )
    .replace(/\s*\|\s*[^|]{2,45}$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isTrackPlayable(track: Track | null | undefined): boolean {
  if (!track) return false;
  return Boolean(
    track.audioUrl ||
      track.audioUrlHigh ||
      track.audioUrlSaver ||
      track.isLocal ||
      track.videoId ||
      track.needsResolve
  );
}

export async function searchJioSaavnSongs(
  query: string,
  limit = 40,
  page = 1,
  noCache = false
): Promise<Track[]> {
  const cleaned = query.trim();
  if (!cleaned) return [];
  try {
    const json = await saavnFetch(
      `/search/songs?query=${encodeURIComponent(cleaned)}&limit=${limit}&page=${page}`,
      noCache
    );
    const rawResults: RawSong[] = json?.data?.results || [];
    return rawResults
      .map(normalizeSong)
      .filter((t): t is Track => t !== null && Boolean(t.audioUrl));
  } catch {
    return [];
  }
}

export async function searchYouTubeMusic(query: string): Promise<Track[]> {
  const cleaned = query.trim();
  if (!cleaned) return [];

  try {
    const edgeData = await fetchJsonWithTimeout(
      `${getEdgeApiBase()}/api/stream?search=${encodeURIComponent(cleaned)}`,
      3800,
      true
    );
    const edgeTracks = Array.isArray(edgeData?.tracks) ? edgeData.tracks : [];
    if (edgeTracks.length > 0) {
      const mapped: Track[] = [];
      for (const item of edgeTracks) {
        const videoId = String(item?.videoId || '');
        if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) continue;
        const rawTitle = String(item?.title || '');
        const title = cleanOfficialTitle(rawTitle) || rawTitle || 'Untitled';
        const uploader = decodeHtml(String(item?.artist || 'YouTube Music'));
        mapped.push({
          id: `yt_${videoId}`,
          title,
          album: 'YouTube Music',
          artists: [{ id: `name:${uploader.toLowerCase()}`, name: uploader }],
          artistText: uploader,
          duration: Number(item?.duration || 0),
          image: upgradeToHttpsUrl(item?.image) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          audioUrl: '',
          source: 'youtube',
          qualityLabel: 'HQ Stream',
          videoId,
          needsResolve: true,
        });
      }
      if (mapped.length > 0) return mapped;
    }
  } catch {}

  const pipedPromises = PIPED_MIRRORS.slice(0, 2).map(async (mirror): Promise<Track[]> => {
    const json = await fetchJsonWithTimeout(
      `${mirror}/search?q=${encodeURIComponent(cleaned)}&filter=music_songs`,
      2600,
      true
    );
    const items = Array.isArray(json?.items) ? json.items : [];
    const mapped: Track[] = [];
    for (const item of items) {
      const urlStr = String(item?.url || '');
      const vidMatch = urlStr.match(/(?:v=|\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
      const videoId = vidMatch?.[1] || '';
      if (!videoId) continue;
      const rawTitle = String(item?.title || '');
      const title = cleanOfficialTitle(rawTitle) || rawTitle || 'Untitled';
      const uploader = decodeHtml(String(item?.uploaderName || 'YouTube Music'));
      mapped.push({
        id: `yt_${videoId}`,
        title,
        album: 'YouTube Music',
        artists: [{ id: `name:${uploader.toLowerCase()}`, name: uploader }],
        artistText: uploader,
        duration: Number(item?.duration || 0),
        image: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        audioUrl: '',
        source: 'youtube',
        qualityLabel: 'HQ Stream',
        videoId,
        needsResolve: true,
      });
    }
    if (mapped.length === 0) throw new Error('No piped tracks');
    return mapped;
  });

  const invPromises = INVIDIOUS_MIRRORS.map(async (mirror): Promise<Track[]> => {
    const json = await fetchJsonWithTimeout(
      `${mirror}/search?q=${encodeURIComponent(cleaned)}&type=video`,
      2800,
      true
    );
    const items = Array.isArray(json) ? json : [];
    const mapped: Track[] = [];
    for (const item of items) {
      const videoId = String(item?.videoId || '');
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) continue;
      const rawTitle = String(item?.title || '');
      const title = cleanOfficialTitle(rawTitle) || rawTitle || 'Untitled';
      const uploader = decodeHtml(String(item?.author || 'YouTube Music'));
      mapped.push({
        id: `yt_${videoId}`,
        title,
        album: 'YouTube Music',
        artists: [{ id: `name:${uploader.toLowerCase()}`, name: uploader }],
        artistText: uploader,
        duration: Number(item?.lengthSeconds || 0),
        image: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        audioUrl: '',
        source: 'youtube',
        qualityLabel: 'HQ Stream',
        videoId,
        needsResolve: true,
      });
    }
    if (mapped.length === 0) throw new Error('No invidious tracks');
    return mapped;
  });

  try {
    return await Promise.any([...pipedPromises, ...invPromises]);
  } catch {
    return [];
  }
}
const RENDER_YT_BACKEND = 'https://sonicwave-yt-backend.onrender.com';

async function fetchFromRenderBackend(videoId: string): Promise<string[]> {
  try {
    const res = await fetch(`${RENDER_YT_BACKEND}/stream?v=${encodeURIComponent(videoId)}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.urls) ? data.urls : [];
  } catch {
    return [];
  }
}
export async function resolveYouTubeAudioStreams(videoId: string): Promise<string[]> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return [];
const renderUrls = await fetchFromRenderBackend(videoId);
  if (renderUrls.length > 0) return renderUrls;
  try {
    const nativeBridge = (window as unknown as {
      AndroidMediaBridge?: { resolveYouTubeAudio?: (vid: string) => string };
    }).AndroidMediaBridge;
    if (nativeBridge && typeof nativeBridge.resolveYouTubeAudio === 'function') {
      const rawJson = nativeBridge.resolveYouTubeAudio(videoId);
      if (rawJson && rawJson.startsWith('[')) {
        const parsed = JSON.parse(rawJson);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (u: unknown): u is string => typeof u === 'string' && u.startsWith('http')
          );
          if (valid.length > 0) {
            return valid.slice(0, 6);
          }
        }
      }
    }
  } catch {}

  const allPiped = [
    ...PIPED_MIRRORS,
    'https://api.piped.private.coffee',
  ];
  const allInv = [
    ...INVIDIOUS_MIRRORS,
    'https://iv.ggtyler.dev/api/v1',
  ];

  const pipedPromises = allPiped.map(async (mirror): Promise<string[]> => {
    const json = await fetchJsonWithTimeout(`${mirror}/streams/${videoId}`, 1800, true);
    const streams = Array.isArray(json?.audioStreams) ? json.audioStreams : [];
    const urls = streams
      .map((s: any) => ({ ...s, safeUrl: upgradeToHttpsUrl(s?.url) }))
      .filter((s: any) => Boolean(s.safeUrl))
      .sort((a: any, b: any) => {
        const aM4a = String(a?.mimeType || '').includes('mp4') ? 1 : 0;
        const bM4a = String(b?.mimeType || '').includes('mp4') ? 1 : 0;
        if (aM4a !== bM4a) return bM4a - aM4a;
        return Number(b?.bitrate || 0) - Number(a?.bitrate || 0);
      })
      .slice(0, 2)
      .map((s: any) => String(s.safeUrl));
    if (urls.length === 0) throw new Error('No audioStreams');
    return urls;
  });

  const invidiousPromises = allInv.map(async (mirror): Promise<string[]> => {
    const json = await fetchJsonWithTimeout(`${mirror}/videos/${videoId}`, 1800, true);
    const formats = Array.isArray(json?.adaptiveFormats) ? json.adaptiveFormats : [];
    const urls = formats
      .filter((f: any) => String(f?.type || '').startsWith('audio/'))
      .map((f: any) => ({ ...f, safeUrl: upgradeToHttpsUrl(f?.url) }))
      .filter((f: any) => Boolean(f.safeUrl))
      .sort((a: any, b: any) => {
        const aM4a = String(a?.type || '').includes('mp4') ? 1 : 0;
        const bM4a = String(b?.type || '').includes('mp4') ? 1 : 0;
        if (aM4a !== bM4a) return bM4a - aM4a;
        return Number(b?.bitrate || 0) - Number(a?.bitrate || 0);
      })
      .slice(0, 2)
      .map((f: any) => String(f.safeUrl));
    if (urls.length === 0) throw new Error('No adaptiveFormats');
    return urls;
  });

  try {
    const fastWinner = await Promise.any([...pipedPromises, ...invidiousPromises]);
    if (fastWinner.length > 0) return fastWinner;
  } catch {}

  try {
    const edgeData = await fetchJsonWithTimeout(
      `${getEdgeApiBase()}/api/stream?v=${encodeURIComponent(videoId)}`,
      4500,
      true
    );
    if (Array.isArray(edgeData?.urls) && edgeData.urls.length > 0) {
      return edgeData.urls.filter(
        (u: unknown): u is string => typeof u === 'string' && u.startsWith('http')
      );
    }
  } catch {}

  return [];
}

export async function resolveYouTubeAudioStream(videoId: string): Promise<string | null> {
  const streams = await resolveYouTubeAudioStreams(videoId);
  return streams[0] || null;
}

function mapItunesRawTrack(r: any): Track {
  const title = sanitizeText(r.trackName, 200);
  const artistName = sanitizeText(r.artistName, 200);
  const artRaw =
    typeof r.artworkUrl100 === 'string'
      ? r.artworkUrl100.replace(/100x100bb/i, '600x600bb')
      : '';
  const releaseDate = typeof r.releaseDate === 'string' ? sanitizeText(r.releaseDate, 40) : undefined;
  const year = releaseDate ? releaseDate.slice(0, 4) : undefined;
  const durationSec = r.trackTimeMillis ? Math.round(Number(r.trackTimeMillis) / 1000) : 0;
  const genre = typeof r.primaryGenreName === 'string' ? sanitizeText(r.primaryGenreName, 60) : undefined;
  const splitArtists = artistName
    .split(/\s*(?:,|&|feat\.|ft\.)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    id: `itunes_${r.trackId}`,
    title,
    album: sanitizeText(r.collectionName || title, 200),
    artists:
      splitArtists.length > 0
        ? splitArtists.map((name) => ({ id: `name:${name.toLowerCase()}`, name }))
        : [{ id: `name:${artistName.toLowerCase()}`, name: artistName }],
    artistText: artistName,
    duration: durationSec,
    image: upgradeToHttpsUrl(artRaw),
    audioUrl: '',
    previewUrl: upgradeToHttpsUrl(r.previewUrl) || undefined,
    year,
    releaseDate,
    language: genre,
    explicit: r.trackExplicitness === 'explicit',
    source: 'itunes',
    qualityLabel: 'HQ Stream',
    needsResolve: true,
    itunesVerified: true,
  };
}

export async function searchItunesTracks(query: string, limit = 15): Promise<Track[]> {
  const cleaned = sanitizeText(query, 140);
  if (!cleaned) return [];

  const [inRes, globalRes] = await Promise.allSettled([
    fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        cleaned
      )}&country=IN&media=music&entity=song&limit=${limit}`,
      3500,
      false
    ),
    fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        cleaned
      )}&media=music&entity=song&limit=${Math.min(10, limit)}`,
      3500,
      false
    ),
  ]);

  const combined: any[] = [];
  if (inRes.status === 'fulfilled' && Array.isArray(inRes.value?.results)) {
    combined.push(...inRes.value.results);
  }
  if (globalRes.status === 'fulfilled' && Array.isArray(globalRes.value?.results)) {
    combined.push(...globalRes.value.results);
  }

  const seenTrackIds = new Set<string>();
  const out: Track[] = [];
  for (const r of combined) {
    if (!r?.trackId || !r?.trackName || !r?.artistName) continue;
    const tid = String(r.trackId);
    if (seenTrackIds.has(tid)) continue;
    seenTrackIds.add(tid);
    out.push(mapItunesRawTrack(r));
  }

  return out;
}

const PLACEHOLDER_ARTIST_NAMES = new Set([
  'youtube music',
  'unknown artist',
  'various artists',
  'local upload',
  '',
]);

const OFFICIAL_MUSIC_LABELS = [
  'think music',
  'think indie',
  'sony music',
  't-series',
  't series',
  'saregama',
  'aditya music',
  'lahari music',
  'sun tv',
  'zee music',
  'tips official',
  'yrf',
  'junglee music',
  'universal music',
  'warner music',
  'vevo',
  'speed records',
  'white hill',
  'desi melodi',
  'noise and grains',
  'muzik247',
  'satyam audios',
  'anand audio',
  'divo music',
  'ed banger',
  'justice',
];

const STRICT_REJECT_YT_KEYWORDS = [
  'karaoke',
  'ringtone',
  'slowed',
  'reverb',
  '8d',
  'teaser',
  'trailer',
  'reaction',
  'making of',
  'behind the scenes',
  'whatsapp status',
  'piano tutorial',
  'guitar lesson',
  'ai cover',
  'chipmunk',
  'nightcore',
  'mashup',
  'parody',
];

function normalizeStrictTitle(raw: string): string {
  return sanitizeText(raw, 220)
    .toLowerCase()
    .replace(/\(from\s+["'“”]?.*?["'“”]?\)/gi, ' ')
    .replace(/\(feat\..*?\)|\[feat\..*?\]|\(ft\..*?\)|\[ft\..*?\]/gi, ' ')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(official\s*(music\s*)?(video|audio|lyric\s*video|visualizer)|lyric\s*video|full\s*(video|audio|song)|hd|4k|hq)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeStrictArtist(raw: string): string {
  return sanitizeText(raw, 200)
    .toLowerCase()
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\b(feat\.?|ft\.?|official|music|vevo)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function computeTitleSimilarity(targetRaw: string, candidateRaw: string): number {
  const a = normalizeStrictTitle(targetRaw);
  const b = normalizeStrictTitle(candidateRaw);
  if (!a || !b) return 0;
  if (a === b) return 1.0;

  const aNoPrefix = stripLeadingHonorific(a);
  const bNoPrefix = stripLeadingHonorific(b);
  if (aNoPrefix && aNoPrefix === bNoPrefix) return 0.98;

  const aPhon = toPhoneticKey(aNoPrefix || a);
  const bPhon = toPhoneticKey(bNoPrefix || b);
  if (aPhon && aPhon === bPhon) return 0.96;

  const maxLen = Math.max(a.length, b.length);
  const levSim = 1 - levenshteinDistance(a, b) / maxLen;

  const aTokens = a.split(' ').filter(Boolean);
  const bTokens = b.split(' ').filter(Boolean);
  const bSet = new Set(bTokens);
  const aSet = new Set(aTokens);
  const intersection = aTokens.filter((t) => bSet.has(t)).length;
  const union = new Set([...aTokens, ...bTokens]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  const phraseContained =
    aTokens.length >= 2 &&
    (` ${b} `.includes(` ${a} `) || (aNoPrefix.length >= 6 && ` ${bNoPrefix} `.includes(` ${aNoPrefix} `)));

  const lengthRatio = Math.min(a.length, b.length) / maxLen;
  const containedScore = phraseContained
    ? lengthRatio >= 0.6
      ? 0.92
      : 0.86
    : 0;

  const singleWordBound =
    aTokens.length === 1 && bTokens.length === 1 && aSet.has(bTokens[0]) ? 1.0 : 0;

  return Math.max(levSim, jaccard, containedScore, singleWordBound);
}

function artistsMatchStrictly(targetArtists: string[], candidateArtistText: string): boolean {
  const realTargets = targetArtists
    .map(normalizeStrictArtist)
    .filter((a) => Boolean(a) && !PLACEHOLDER_ARTIST_NAMES.has(a));

  if (realTargets.length === 0) return true;

  const candNorm = normalizeStrictArtist(candidateArtistText);
  if (!candNorm) return false;

  const candPhon = toPhoneticKey(candNorm);
  const candTokens = new Set(candNorm.split(' ').filter((t) => t.length >= 2));
  const candPhonTokens = new Set(candPhon.split(' ').filter((t) => t.length >= 2));

  for (const target of realTargets) {
    if (candNorm === target || candNorm.includes(target) || target.includes(candNorm)) {
      return true;
    }

    const targetPhon = toPhoneticKey(target);
    if (
      targetPhon &&
      candPhon &&
      (candPhon === targetPhon || candPhon.includes(targetPhon) || targetPhon.includes(candPhon))
    ) {
      return true;
    }

    const tTokens = target.split(' ').filter((t) => t.length >= 2);
    if (tTokens.length === 0) continue;

    const matched = tTokens.filter((tok) => {
      const tokPhon = toPhoneticKey(tok);
      return (
        candTokens.has(tok) ||
        (tokPhon && candPhonTokens.has(tokPhon)) ||
        Array.from(candTokens).some(
          (ct) => ct.length >= 5 && tok.length >= 5 && levenshteinDistance(ct, tok) <= 1
        )
      );
    });
    if (matched.length / tTokens.length >= 0.75) {
      return true;
    }
  }

  return false;
}

function verifyYouTubeCandidateMatchesTrack(
  targetTitle: string,
  targetArtists: string[],
  ytCandidate: Track
): boolean {
  const rawYtTitle = ytCandidate.title || '';
  const targetTitleLower = targetTitle.toLowerCase();
  const ytLower = rawYtTitle.toLowerCase();

  const targetWantsReject = STRICT_REJECT_YT_KEYWORDS.some((kw) => targetTitleLower.includes(kw));
  if (!targetWantsReject && STRICT_REJECT_YT_KEYWORDS.some((kw) => ytLower.includes(kw))) {
    return false;
  }

  const targetNorm = normalizeStrictTitle(targetTitle);
  if (!targetNorm) return false;

  const tokenMatch = computeSmartKeywordTokenMatch(
    targetTitle,
    targetArtists,
    rawYtTitle,
    ytCandidate.artistText || ''
  );

  const segments = [
    rawYtTitle,
    ...rawYtTitle.split(/\s*[\-|–—•:]\s*/).filter((s) => s.trim().length >= 2),
  ];
  const fullYtNorm = normalizeStrictTitle(rawYtTitle);
  const titleContainsTarget =
    ` ${fullYtNorm} `.includes(` ${targetNorm} `) ||
    (targetNorm.length >= 5 && fullYtNorm.includes(targetNorm));
  const bestSegmentSim = Math.max(
    ...segments.map((seg) => computeTitleSimilarity(targetTitle, seg))
  );

  const titlePasses =
    tokenMatch.titleCoverage >= 0.7 || titleContainsTarget || bestSegmentSim >= 0.78;
  if (!titlePasses) {
    return false;
  }

  const combinedArtistAndTitle = `${ytCandidate.artistText} ${rawYtTitle}`;
  if (tokenMatch.artistMatched || artistsMatchStrictly(targetArtists, combinedArtistAndTitle)) {
    return true;
  }

  const uploaderLower = (ytCandidate.artistText || '').toLowerCase();
  const isOfficialLabel = OFFICIAL_MUSIC_LABELS.some((lbl) => uploaderLower.includes(lbl));
  const isMultiWord = targetNorm.split(' ').filter(Boolean).length >= 2;
  if (
    isOfficialLabel &&
    ((isMultiWord && (tokenMatch.titleCoverage >= 0.75 || titleContainsTarget || bestSegmentSim >= 0.8)) ||
      (!isMultiWord && (titleContainsTarget || bestSegmentSim >= 0.9)))
  ) {
    return true;
  }

  if (isMultiWord && tokenMatch.titleCoverage >= 0.99 && targetNorm.length >= 9) {
    return true;
  }

  return false;
}

export interface ResolvedStreamResult {
  playbackMode: 'audio' | 'youtube_iframe';
  url: string;
  fallbackUrls?: string[];
  youtubeVideoId?: string;
  fallbackVideoIds?: string[];
  qualityLabel: '320kbps' | 'HQ Stream';
  audioUrlHigh?: string;
  audioUrlSaver?: string;
  unavailableReason?: string;
}

export async function resolvePlayableStream(
  track: Track,
  quality: AudioQuality = 'high'
): Promise<ResolvedStreamResult> {
  if (!securityMonitor.recordApiRequest('resolvePlayableStream')) {
    return {
      playbackMode: 'audio',
      url: '',
      fallbackUrls: [],
      qualityLabel: 'HQ Stream',
      unavailableReason: 'Playback paused by Security Shield rate limiter',
    };
  }
  const preferHigh = quality !== 'saver';

  if (track.isLocal && (track.audioUrlHigh || track.audioUrl || track.audioUrlSaver)) {
    const rawUrl = preferHigh
      ? track.audioUrlHigh || track.audioUrl || track.audioUrlSaver || ''
      : track.audioUrlSaver || track.audioUrl || track.audioUrlHigh || '';
    const safeUrl = upgradeToHttpsUrl(rawUrl, true);
    if (safeUrl) {
      return {
        playbackMode: 'audio',
        url: safeUrl,
        fallbackUrls: [],
        youtubeVideoId: track.videoId,
        qualityLabel: track.qualityLabel || '320kbps',
        audioUrlHigh: safeUrl,
        audioUrlSaver: safeUrl,
      };
    }
  }

  const directCandidate = preferHigh
    ? track.audioUrlHigh || track.audioUrl || track.audioUrlSaver || ''
    : track.audioUrlSaver || track.audioUrl || track.audioUrlHigh || '';
  const safeDirect = upgradeToHttpsUrl(directCandidate, true);
  if (safeDirect && !isShortPreviewUrl(safeDirect)) {
    const fallbacks = (track.fallbackAudioUrls || [])
      .map((u) => upgradeToHttpsUrl(u, true))
      .filter((u): u is string => Boolean(u) && u !== safeDirect);
    return {
      playbackMode: 'audio',
      url: safeDirect,
      fallbackUrls: fallbacks,
      youtubeVideoId: track.videoId,
      qualityLabel: track.qualityLabel || '320kbps',
      audioUrlHigh: upgradeToHttpsUrl(track.audioUrlHigh || safeDirect, true),
      audioUrlSaver: upgradeToHttpsUrl(track.audioUrlSaver || safeDirect, true),
    };
  }

  const cached = resolvedAudioCache.get(track.id);
  if (cached?.audioUrlHigh) {
    return {
      playbackMode: 'audio',
      url: cached.audioUrlHigh,
      fallbackUrls: cached.fallbackUrls,
      youtubeVideoId: cached.youtubeVideoId,
      fallbackVideoIds: cached.fallbackVideoIds,
      qualityLabel: cached.qualityLabel,
      audioUrlHigh: cached.audioUrlHigh,
      audioUrlSaver: cached.audioUrlSaver,
    };
  }

  const searchTitle = cleanOfficialTitle(track.title) || track.title;
  const artistName =
    track.artists[0]?.name && !PLACEHOLDER_ARTIST_NAMES.has(track.artists[0].name.toLowerCase())
      ? track.artists[0].name
      : '';
  const cleanArtist = artistName.split(/[,&]/)[0]?.trim() || '';
  const fullQuery = `${searchTitle} ${cleanArtist}`.trim();

  // JioSaavn-First: Strict Title + Artist Match so wrong covers never play
  try {
    const [saavnDirectRes, edgeSaavnRes] = await Promise.allSettled([
      saavnFetch(
        `/search/songs?query=${encodeURIComponent(fullQuery || searchTitle)}&limit=10&page=1`,
        false
      ),
      fetchJsonWithTimeout(
        `${getEdgeApiBase()}/api/stream?saavn=${encodeURIComponent(fullQuery || searchTitle)}`,
        2800,
        true
      ),
    ]);

    if (saavnDirectRes.status === 'fulfilled' && Array.isArray(saavnDirectRes.value?.data?.results)) {
      const normalized = saavnDirectRes.value.data.results
        .map(normalizeSong)
        .filter((t: Track | null): t is Track => t !== null && Boolean(t.audioUrl));
      const nonDerivative = normalized.filter(
        (cand: Track) => !DERIVATIVE_KEYWORDS.some((kw) => cand.title.toLowerCase().includes(kw))
      );
      const strictMatch = nonDerivative.find(
        (cand: Track) =>
          computeTitleSimilarity(searchTitle, cand.title) >= 0.72 &&
          artistsMatchStrictly(
            track.artists.map((a) => a.name),
            `${cand.artistText} ${cand.title}`
          )
      );
      const exactTitleFallback = nonDerivative.find(
        (cand: Track) => computeTitleSimilarity(searchTitle, cand.title) >= 0.88
      );
      const bestMatch = strictMatch || exactTitleFallback;

      if (bestMatch) {
        const chosenUrl = preferHigh
          ? bestMatch.audioUrlHigh || bestMatch.audioUrl
          : bestMatch.audioUrlSaver || bestMatch.audioUrl;
        if (chosenUrl) {
          const allFallbacks = (bestMatch.fallbackAudioUrls || []).filter((u) => u && u !== chosenUrl);
          resolvedAudioCache.set(track.id, {
            playbackMode: 'audio',
            audioUrlHigh: bestMatch.audioUrlHigh || chosenUrl,
            audioUrlSaver: bestMatch.audioUrlSaver || chosenUrl,
            fallbackUrls: allFallbacks,
            youtubeVideoId: track.videoId,
            qualityLabel: bestMatch.qualityLabel || '320kbps',
          });
          return {
            playbackMode: 'audio',
            url: chosenUrl,
            fallbackUrls: allFallbacks,
            youtubeVideoId: track.videoId,
            qualityLabel: bestMatch.qualityLabel || '320kbps',
            audioUrlHigh: bestMatch.audioUrlHigh || chosenUrl,
            audioUrlSaver: bestMatch.audioUrlSaver || chosenUrl,
          };
        }
      }
    }

    if (edgeSaavnRes.status === 'fulfilled' && Array.isArray(edgeSaavnRes.value?.urls)) {
      const edgeUrls: string[] = edgeSaavnRes.value.urls.filter(
        (u: unknown): u is string => typeof u === 'string' && u.startsWith('http')
      );
      if (edgeUrls.length > 0 && track.source !== 'youtube') {
        resolvedAudioCache.set(track.id, {
          playbackMode: 'audio',
          audioUrlHigh: edgeUrls[0],
          audioUrlSaver: edgeUrls[1] || edgeUrls[0],
          fallbackUrls: edgeUrls.slice(1),
          youtubeVideoId: track.videoId,
          qualityLabel: '320kbps',
        });
        return {
          playbackMode: 'audio',
          url: edgeUrls[0],
          fallbackUrls: edgeUrls.slice(1),
          youtubeVideoId: track.videoId,
          qualityLabel: '320kbps',
          audioUrlHigh: edgeUrls[0],
          audioUrlSaver: edgeUrls[1] || edgeUrls[0],
        };
      }
    }
  } catch {}

  let primaryVideoId =
    track.videoId && /^[a-zA-Z0-9_-]{11}$/.test(track.videoId) ? track.videoId : undefined;
  let fallbackVids: string[] = [];

  if (!primaryVideoId) {
    const rawYtList = await searchYouTubeMusic(`${fullQuery || searchTitle} official audio`);
    const targetArtists = track.artists.map((a) => a.name);
    const cleanYtList = rawYtList.filter(
      (cand) => !DERIVATIVE_KEYWORDS.some((kw) => cand.title.toLowerCase().includes(kw))
    );
    const verifiedYtList = cleanYtList.filter((cand) =>
      verifyYouTubeCandidateMatchesTrack(searchTitle, targetArtists, cand)
    );
    const finalYtList =
      verifiedYtList.length > 0
        ? verifiedYtList
        : cleanYtList.length > 0
        ? cleanYtList
        : rawYtList;

    if (finalYtList.length > 0 && finalYtList[0].videoId) {
      primaryVideoId = finalYtList[0].videoId;
      fallbackVids = finalYtList.slice(1, 5).map((t) => t.videoId!).filter(Boolean);
    }
  }

  if (primaryVideoId) {
    const ytStreams = await resolveYouTubeAudioStreams(primaryVideoId);
    if (ytStreams.length > 0) {
      resolvedAudioCache.set(track.id, {
        playbackMode: 'audio',
        audioUrlHigh: ytStreams[0],
        audioUrlSaver: ytStreams[1] || ytStreams[0],
        fallbackUrls: ytStreams.slice(1),
        youtubeVideoId: primaryVideoId,
        fallbackVideoIds: fallbackVids,
        qualityLabel: 'HQ Stream',
      });
      return {
        playbackMode: 'audio',
        url: ytStreams[0],
        fallbackUrls: ytStreams.slice(1),
        youtubeVideoId: primaryVideoId,
        fallbackVideoIds: fallbackVids,
        qualityLabel: 'HQ Stream',
        audioUrlHigh: ytStreams[0],
        audioUrlSaver: ytStreams[1] || ytStreams[0],
      };
    }

    return {
      playbackMode: 'youtube_iframe',
      url: '',
      youtubeVideoId: primaryVideoId,
      fallbackVideoIds: fallbackVids,
      qualityLabel: 'HQ Stream',
    };
  }

  const fallbackPreview = upgradeToHttpsUrl(track.previewUrl || '', true);
  if (fallbackPreview) {
    return {
      playbackMode: 'audio',
      url: fallbackPreview,
      fallbackUrls: [],
      qualityLabel: 'HQ Stream',
      audioUrlHigh: fallbackPreview,
      audioUrlSaver: fallbackPreview,
    };
  }

  return {
    playbackMode: 'audio',
    url: '',
    fallbackUrls: [],
    qualityLabel: 'HQ Stream',
    unavailableReason: 'Full official stream unavailable for this track yet',
  };
}

export const resolveUniversalTrackAudio = resolvePlayableStream;

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/\(feat\..*?\)|\[feat\..*?\]|\(ft\..*?\)/gi, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripParenthetical(text: string): string {
  return normalizeForMatch(text.replace(/\(.*?\)|\[.*?\]/g, ' '));
}

function stripLeadingHonorific(text: string): string {
  return text.replace(/^(shri|sri|shree|om|the|a|an)\s+/i, '').trim();
}

export function rankSongsForQuery(
  tracks: Track[],
  rawQuery: string,
  targetLanguage?: string
): Track[] {
  const intent = detectSearchLanguageIntent(rawQuery);
  const effectiveLang = (targetLanguage || (intent.hasExplicitModifier ? intent.language : undefined))?.toLowerCase();
  const queryPlan = buildSmartQueryPlan(intent.hasExplicitModifier ? intent.coreQuery : rawQuery);
  const queryNorm = normalizeForMatch(queryPlan.primary);
  const rawQueryNorm = normalizeForMatch(rawQuery);
  const queryNoPrefix = stripLeadingHonorific(queryNorm);
  const queryLower = rawQuery.toLowerCase();
  const queryWantsDerivative =
    DERIVATIVE_KEYWORDS.some((kw) => queryLower.includes(kw)) ||
    /\b(bgm|theme|ost|phonk|instrumental|score|soundtrack)\b/i.test(queryLower);

  const scored = tracks
    .filter((t) => isTrackPlayable(t))
    .map((track) => {
      let score = 0;
      const titleLower = track.title.toLowerCase();
      const albumLower = track.album.toLowerCase();
      const titleNorm = normalizeForMatch(track.title);
      const baseTitle = stripParenthetical(track.title);
      const baseNoPrefix = stripLeadingHonorific(baseTitle);
      const primaryArtistNorm = normalizeForMatch(track.artists[0]?.name || '');
      const allArtistsNorm = normalizeForMatch(track.artistText);

      const fuzzyTitleSim = Math.max(
        computeFuzzyMatchScore(queryPlan.primary, baseTitle || track.title),
        computeFuzzyMatchScore(rawQuery, baseTitle || track.title)
      );
      const fuzzyArtistSim = Math.max(
        computeFuzzyMatchScore(queryPlan.primary, track.artists[0]?.name || track.artistText),
        computeFuzzyMatchScore(rawQuery, track.artistText)
      );

      let isStrongTitleMatch = false;
      if (
        titleNorm === queryNorm ||
        baseTitle === queryNorm ||
        baseNoPrefix === queryNoPrefix ||
        titleNorm === rawQueryNorm ||
        baseTitle === rawQueryNorm
      ) {
        score += 255;
        isStrongTitleMatch = true;
      } else if (
        titleNorm.startsWith(queryNorm) ||
        baseTitle.startsWith(queryNorm) ||
        baseNoPrefix.startsWith(queryNoPrefix)
      ) {
        score += 195;
        isStrongTitleMatch = true;
      } else if (fuzzyTitleSim >= 0.88) {
        score += Math.round(fuzzyTitleSim * 235);
        isStrongTitleMatch = true;
      } else if (
        queryNorm.length >= 3 &&
        (titleNorm.includes(` ${queryNorm}`) || baseTitle.includes(queryNorm))
      ) {
        score += 155;
        isStrongTitleMatch = true;
      } else if (fuzzyTitleSim >= 0.72) {
        score += Math.round(fuzzyTitleSim * 165);
        isStrongTitleMatch = true;
      } else if (titleNorm.includes(queryNorm)) {
        score += 95;
      }

      let isStrongArtistMatch = false;
      if (primaryArtistNorm === queryNorm || fuzzyArtistSim >= 0.94) {
        score += 230;
        isStrongArtistMatch = true;
      } else if (
        (primaryArtistNorm.startsWith(queryNorm) && queryNorm.length >= 3) ||
        fuzzyArtistSim >= 0.84
      ) {
        score += 175;
        isStrongArtistMatch = true;
      } else if (allArtistsNorm.includes(queryNorm)) {
        score += 125;
        isStrongArtistMatch = true;
      }

      const queryTokens = queryNorm.split(' ').filter((w) => w.length > 1);
      if (queryTokens.length >= 2) {
        const combined = `${titleNorm} ${allArtistsNorm}`;
        const combinedPhon = toPhoneticKey(combined);
        const matchedTokens = queryTokens.filter((tok) => {
          const tokPhon = toPhoneticKey(tok);
          return combined.includes(tok) || (tokPhon.length >= 3 && combinedPhon.includes(tokPhon));
        }).length;
        score += (matchedTokens / queryTokens.length) * 145;
        if (matchedTokens === queryTokens.length) {
          score += 75;
        }
      }

      if (effectiveLang) {
        const trackLang = inferCanonicalLanguage(
          track.language,
          track.title,
          track.album
        ).toLowerCase();
        const combinedMeta = `${track.language || ''} ${track.title} ${track.album}`.toLowerCase();
        const exactLangTag =
          trackLang === effectiveLang || combinedMeta.includes(effectiveLang);

        if (exactLangTag) {
          score += isStrongTitleMatch || isStrongArtistMatch ? 360 : 210;
        } else if (trackLang !== 'other') {
          score -= 140;
        }
      }

      const plays = track.playCount || 0;
      if (plays > 0) {
        score += Math.log10(plays + 1) * 34;
        if (plays >= 100_000_000) score += 210;
        else if (plays >= 50_000_000) score += 170;
        else if (plays >= 10_000_000) score += 130;
        else if (plays >= 1_000_000) score += 85;
        else if (plays >= 100_000) score += 40;
        else if (plays < 5_000 && !track.itunesVerified) score -= 75;
      }

      if (track.itunesVerified || track.source === 'itunes') {
        score += isStrongTitleMatch || isStrongArtistMatch ? 120 : 65;
      }
      if (track.source === 'saavn') {
        score += track.qualityLabel === '320kbps' ? 180 : 140;
      } else if (track.source === 'youtube') {
        score += isStrongTitleMatch || isStrongArtistMatch ? 40 : 10;
      }

      if (isStrongTitleMatch || isStrongArtistMatch) {
        if (track.year === '2026') score += 68;
        else if (track.year === '2025') score += 38;

        const isSouthOrIndieArtist =
          /\b(sai abhyankkar|anirudh|santhosh narayanan|gv prakash|g\.?v\.?\s*prakash|yuvan|thaman|devi sri prasad|sushin shyam|hesham abdul wahab|paal dabba|ar rahman|a\.?r\.?\s*rahman|shashwat sachdev|justice|tame impala|sza)\b/i.test(
            allArtistsNorm
          );
        if (
          isSouthOrIndieArtist &&
          (track.year === '2026' || track.year === '2025' || track.itunesVerified || track.source === 'youtube' || track.source === 'saavn')
        ) {
          score += 55;
        }
      }

      if (!queryWantsDerivative) {
        const isDerivative = DERIVATIVE_KEYWORDS.some(
          (kw) => titleLower.includes(kw) || albumLower.includes(kw)
        );
        if (isDerivative) {
          score -= 320;
        }
        if (track.language?.toLowerCase() === 'instrumental') {
          score -= 220;
        }
      }

      return { track, score };
    });

  scored.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.5) return b.score - a.score;
    return (b.track.playCount || 0) - (a.track.playCount || 0);
  });

  const seen = new Set<string>();
  const deduped: Track[] = [];
  for (const item of scored) {
    const langTag = inferCanonicalLanguage(item.track.language, item.track.title, item.track.album);
    const key = effectiveLang
      ? `${toPhoneticKey(stripParenthetical(item.track.title))}::${toPhoneticKey(
          item.track.artists[0]?.name || ''
        )}::${langTag}`
      : `${toPhoneticKey(stripParenthetical(item.track.title))}::${toPhoneticKey(
          item.track.artists[0]?.name || ''
        )}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item.track);
    }
  }

  return deduped;
}

const REGION_QUERY_SUFFIX: Record<RegionFilter, string> = {
  all: '',
  hindi: 'hindi',
  punjabi: 'punjabi',
  south: 'tamil telugu malayalam kannada',
  english: 'english',
  just_released: '2026',
};

function matchesRegionFilter(track: Track, filter: RegionFilter): boolean {
  if (filter === 'all') return true;
  const lang = (track.language || '').toLowerCase();
  const combined = `${track.title} ${track.album} ${track.artistText} ${lang}`.toLowerCase();

  if (filter === 'hindi') {
    return lang.includes('hindi') || lang.includes('bollywood') || combined.includes('hindi');
  }
  if (filter === 'punjabi') {
    return lang.includes('punjabi') || combined.includes('punjabi');
  }
  if (filter === 'south') {
    return (
      lang.includes('tamil') ||
      lang.includes('telugu') ||
      lang.includes('malayalam') ||
      lang.includes('kannada') ||
      /\b(tamil|telugu|malayalam|kannada|kollywood|tollywood|mollywood|sandalwood)\b/i.test(combined)
    );
  }
  if (filter === 'english') {
    return (
      lang.includes('english') ||
      lang.includes('pop') ||
      lang.includes('hip-hop') ||
      lang.includes('r&b') ||
      lang.includes('rock') ||
      lang.includes('electronic') ||
      track.source === 'itunes' ||
      track.source === 'deezer'
    );
  }
  if (filter === 'just_released') {
    const yr = Number(track.year || 0);
    return yr >= 2025 || (track.releaseDate ? track.releaseDate.startsWith('2026') || track.releaseDate.startsWith('2025') : false);
  }
  return true;
}

export async function searchUniversalSongs(
  query: string,
  regionFilter: RegionFilter = 'all'
): Promise<Track[]> {
  const cleaned = query.trim();
  if (!cleaned) return [];
  if (!securityMonitor.recordApiRequest('searchUniversalSongs')) return [];

  const langIntent = detectSearchLanguageIntent(cleaned);
  const plan = buildSmartQueryPlan(cleaned);
  const suffix = REGION_QUERY_SUFFIX[regionFilter];
  const withSuffix = (q: string) =>
    suffix && !q.toLowerCase().includes(suffix.split(' ')[0]) ? `${q} ${suffix}` : q;

  const primaryQuery = withSuffix(plan.primary);
  const secondaryVariant = plan.variants[1]
    ? withSuffix(plan.variants[1])
    : langIntent.hasExplicitModifier && langIntent.language
    ? `${langIntent.coreQuery} ${langIntent.language} movie song`
    : null;

  const [saavnRes, ytRes, itunesRes, altSaavnRes, altYtRes, localizedAlbumsRes] =
    await Promise.allSettled([
      searchJioSaavnSongs(primaryQuery, 40, 1, regionFilter === 'just_released'),
      searchYouTubeMusic(primaryQuery),
      searchItunesTracks(primaryQuery, 18),
      secondaryVariant ? searchJioSaavnSongs(secondaryVariant, 24, 1, false) : Promise.resolve([]),
      secondaryVariant ? searchYouTubeMusic(secondaryVariant) : Promise.resolve([]),
      langIntent.hasExplicitModifier && langIntent.language
        ? searchAlbums(`${langIntent.coreQuery} ${langIntent.language}`, 6).catch(() => [])
        : Promise.resolve([]),
    ]);

  const saavnTracks = [
    ...(saavnRes.status === 'fulfilled' ? saavnRes.value : []),
    ...(altSaavnRes.status === 'fulfilled' ? altSaavnRes.value : []),
  ];
  const ytTracks = [
    ...(ytRes.status === 'fulfilled' ? ytRes.value : []),
    ...(altYtRes.status === 'fulfilled' ? altYtRes.value : []),
  ];
  const itunesTracks = itunesRes.status === 'fulfilled' ? itunesRes.value : [];
  const localizedAlbums =
    localizedAlbumsRes.status === 'fulfilled' ? localizedAlbumsRes.value : [];

  const buildPhoneticTrackKey = (t: Track) =>
    `${toPhoneticKey(stripParenthetical(t.title))}::${toPhoneticKey(t.artists[0]?.name || '')}`;

  const matchingLocalizedAlbum =
    langIntent.hasExplicitModifier && langIntent.language
      ? localizedAlbums.find(
          (alb) =>
            inferCanonicalLanguage(alb.language, alb.name, alb.artistText).toLowerCase() ===
            langIntent.language!.toLowerCase()
        ) || localizedAlbums[0]
      : undefined;

  const applyLocalizedMovieMetadata = (track: Track): Track => {
    const trackLang = inferCanonicalLanguage(track.language, track.title, track.album);
    const hasMovieAlbum =
      track.album &&
      track.album !== 'YouTube Music' &&
      normalizeForMatch(track.album) !== normalizeForMatch(track.title);

    let localizedSubtitle = track.localizedSubtitle;
    let localizedImage = track.image;

    if (langIntent.hasExplicitModifier && langIntent.language) {
      const targetLang = langIntent.language;
      const isTargetLangTrack =
        trackLang === targetLang ||
        `${track.title} ${track.album} ${track.language || ''}`
          .toLowerCase()
          .includes(targetLang.toLowerCase());

      if (isTargetLangTrack) {
        if (hasMovieAlbum) {
          const alreadyTagged = track.album.toLowerCase().includes(targetLang.toLowerCase());
          localizedSubtitle = alreadyTagged
            ? `From "${track.album}"`
            : `From "${track.album} (${targetLang})"`;
        } else if (matchingLocalizedAlbum?.name) {
          const alreadyTagged = matchingLocalizedAlbum.name
            .toLowerCase()
            .includes(targetLang.toLowerCase());
          localizedSubtitle = alreadyTagged
            ? `From "${matchingLocalizedAlbum.name}"`
            : `From "${matchingLocalizedAlbum.name} (${targetLang})"`;
        }
        if (
          matchingLocalizedAlbum?.image &&
          (track.source === 'youtube' || !track.image || targetLang === 'Hindi')
        ) {
          if (track.source === 'youtube' || !hasMovieAlbum) {
            localizedImage = matchingLocalizedAlbum.image;
          }
        }
      }
    } else if (hasMovieAlbum && trackLang === 'Hindi') {
      localizedSubtitle = `From "${track.album}"`;
    }

    return {
      ...track,
      image: localizedImage,
      localizedSubtitle,
    };
  };

  const itunesByKey = new Map<string, Track>();
  for (const it of itunesTracks) {
    const key = buildPhoneticTrackKey(it);
    if (!itunesByKey.has(key)) {
      itunesByKey.set(key, it);
    }
  }

  const findMatchingYtForTrack = (target: Track): Track | undefined => {
    const targetArtists = target.artists.map((a) => a.name);
    return ytTracks.find(
      (yt) => Boolean(yt.videoId) && verifyYouTubeCandidateMatchesTrack(target.title, targetArtists, yt)
    );
  };

  const matchedItunesKeys = new Set<string>();

  const enrichedSaavn = saavnTracks.map((track) => {
    const key = buildPhoneticTrackKey(track);
    const official = itunesByKey.get(key);
    if (official) {
      matchedItunesKeys.add(key);
      const keepLocalizedSaavnArt =
        langIntent.language === 'Hindi' &&
        track.language?.toLowerCase() === 'hindi' &&
        Boolean(track.image);
      return applyLocalizedMovieMetadata({
        ...track,
        image: keepLocalizedSaavnArt ? track.image : official.image || track.image,
        releaseDate: official.releaseDate || track.releaseDate,
        year: official.year || track.year,
        previewUrl: official.previewUrl || track.previewUrl,
        qualityLabel: track.qualityLabel || ('320kbps' as const),
        itunesVerified: true,
      });
    }
    return applyLocalizedMovieMetadata(track);
  });

  const uniqueItunes = itunesTracks
    .filter((it) => !matchedItunesKeys.has(buildPhoneticTrackKey(it)))
    .map((it) => {
      const matchedYt = findMatchingYtForTrack(it);
      return applyLocalizedMovieMetadata({
        ...it,
        videoId: matchedYt?.videoId || it.videoId,
        itunesVerified: true,
      });
    });

  const localizedYt = ytTracks.map(applyLocalizedMovieMetadata);

  const merged = [...enrichedSaavn, ...uniqueItunes, ...localizedYt];
  const ranked = rankSongsForQuery(
    merged,
    cleaned,
    langIntent.hasExplicitModifier ? langIntent.language : undefined
  );

  if (regionFilter === 'all') {
    return ranked;
  }

  const matching = ranked.filter((t) => matchesRegionFilter(t, regionFilter));
  const others = ranked.filter((t) => !matchesRegionFilter(t, regionFilter));
  return matching.length >= 4 ? [...matching, ...others.slice(0, 8)] : ranked;
}

export async function fetchLanguageVersions(rawQuery: string): Promise<LanguageVersionGroup[]> {
  const intent = detectSearchLanguageIntent(rawQuery);
  const core = intent.coreQuery.trim();
  if (core.length < 2) return [];

  const targetLanguages = ['Hindi', 'Tamil', 'Telugu', 'Malayalam', 'Kannada'] as const;

  const settled = await Promise.allSettled(
    targetLanguages.map(async (lang): Promise<LanguageVersionGroup | null> => {
      const q = `${core} ${lang}`;
      const [saavnRes, ytRes] = await Promise.allSettled([
        searchJioSaavnSongs(q, 14, 1, false),
        searchYouTubeMusic(q),
      ]);

      const rawTracks = [
        ...(saavnRes.status === 'fulfilled' ? saavnRes.value : []),
        ...(ytRes.status === 'fulfilled' ? ytRes.value.slice(0, 6) : []),
      ];

      const matching = rankSongsForQuery(rawTracks, q, lang)
        .filter((t) => {
          const detected = inferCanonicalLanguage(t.language, t.title, t.album);
          const combined = `${t.title} ${t.album} ${t.language || ''}`.toLowerCase();
          const langOk = detected === lang || combined.includes(lang.toLowerCase());
          const coreSim = Math.max(
            computeFuzzyMatchScore(core, stripParenthetical(t.title) || t.title),
            computeFuzzyMatchScore(core, t.album || '')
          );
          return langOk && coreSim >= 0.45;
        })
        .slice(0, 4)
        .map((t) => {
          const hasAlbum =
            t.album &&
            t.album !== 'YouTube Music' &&
            normalizeForMatch(t.album) !== normalizeForMatch(t.title);
          const alreadyHasLang = t.album.toLowerCase().includes(lang.toLowerCase());
          return {
            ...t,
            language: t.language || lang,
            localizedSubtitle:
              t.localizedSubtitle ||
              (hasAlbum
                ? alreadyHasLang
                  ? `From "${t.album}"`
                  : `From "${t.album} (${lang})"`
                : `${lang} Version`),
          };
        });

      if (matching.length === 0) return null;
      return { language: lang, tracks: matching };
    })
  );

  const groups: LanguageVersionGroup[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value && r.value.tracks.length > 0) {
      groups.push(r.value);
    }
  }

  if (intent.language) {
    groups.sort((a, b) => {
      if (a.language === intent.language) return -1;
      if (b.language === intent.language) return 1;
      return 0;
    });
  }

  return groups;
}

export async function fetchPredictiveSuggestions(query: string): Promise<PredictiveSuggestion[]> {
  const cleaned = sanitizeText(query, 120);
  if (cleaned.length < 2) return [];

  const plan = buildSmartQueryPlan(cleaned);
  const searchTerm = plan.primary;

  const [itunesInRes, saavnSongsRes, saavnArtistsRes, ytMusicRes] = await Promise.allSettled([
    fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        searchTerm
      )}&country=IN&entity=song,musicArtist&limit=6`,
      2600,
      false
    ),
    searchJioSaavnSongs(searchTerm, 10, 1, false),
    searchArtists(searchTerm, 4),
    searchYouTubeMusic(searchTerm),
  ]);

  const itunesSongs: Track[] = [];
  const itunesArtists: ArtistRef[] = [];

  if (itunesInRes.status === 'fulfilled' && Array.isArray(itunesInRes.value?.results)) {
    for (const item of itunesInRes.value.results) {
      if (item?.wrapperType === 'track' && item?.trackId && item?.trackName && item?.artistName) {
        itunesSongs.push(mapItunesRawTrack(item));
      } else if (item?.wrapperType === 'artist' && item?.artistName) {
        const name = sanitizeText(item.artistName, 140);
        if (name) {
          itunesArtists.push({
            id: `name:${name.toLowerCase()}`,
            name,
          });
        }
      }
    }
  }

  const saavnSongs = saavnSongsRes.status === 'fulfilled' ? saavnSongsRes.value : [];
  const saavnArtists = saavnArtistsRes.status === 'fulfilled' ? saavnArtistsRes.value : [];
  const ytSongs = ytMusicRes.status === 'fulfilled' ? ytMusicRes.value.slice(0, 6) : [];

  const itunesMap = new Map<string, Track>();
  for (const it of itunesSongs) {
    const key = `${toPhoneticKey(stripParenthetical(it.title))}::${toPhoneticKey(it.artists[0]?.name || '')}`;
    if (!itunesMap.has(key)) itunesMap.set(key, it);
  }
  const matchedKeys = new Set<string>();
  const enrichedSaavn = saavnSongs.map((t) => {
    const key = `${toPhoneticKey(stripParenthetical(t.title))}::${toPhoneticKey(t.artists[0]?.name || '')}`;
    const official = itunesMap.get(key);
    if (official) {
      matchedKeys.add(key);
      return {
        ...t,
        image: official.image || t.image,
        releaseDate: official.releaseDate || t.releaseDate,
        year: official.year || t.year,
        itunesVerified: true,
      };
    }
    return t;
  });

  const unmatchedItunes = itunesSongs
    .filter((it) => {
      const key = `${toPhoneticKey(stripParenthetical(it.title))}::${toPhoneticKey(it.artists[0]?.name || '')}`;
      return !matchedKeys.has(key);
    })
    .map((it) => {
      const matchedYt = ytSongs.find(
        (yt) => yt.videoId && verifyYouTubeCandidateMatchesTrack(it.title, it.artists.map((a) => a.name), yt)
      );
      return matchedYt ? { ...it, videoId: matchedYt.videoId } : it;
    });

  const rankedTracks = rankSongsForQuery([...enrichedSaavn, ...unmatchedItunes, ...ytSongs], searchTerm);

  const suggestions: PredictiveSuggestion[] = [];
  const seenKeys = new Set<string>();

  const mergedArtists: ArtistRef[] = [...saavnArtists];
  for (const ia of itunesArtists) {
    if (!mergedArtists.some((a) => toPhoneticKey(a.name) === toPhoneticKey(ia.name))) {
      mergedArtists.push(ia);
    }
  }

  const topExactArtist = mergedArtists.find(
    (a) => computeFuzzyMatchScore(searchTerm, a.name) >= 0.88
  );

  if (topExactArtist) {
    const key = `artist::${toPhoneticKey(topExactArtist.name)}`;
    seenKeys.add(key);
    suggestions.push({
      id: `sug_artist_${topExactArtist.id}`,
      type: 'artist',
      title: topExactArtist.name,
      subtitle: 'Artist',
      queryText: topExactArtist.name,
      image: topExactArtist.image || rankedTracks[0]?.image,
      artist: topExactArtist,
    });
  }

  for (const track of rankedTracks) {
    const key = `song::${toPhoneticKey(stripParenthetical(track.title))}::${toPhoneticKey(
      track.artists[0]?.name || ''
    )}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    suggestions.push({
      id: `sug_song_${track.id}`,
      type: 'song',
      title: track.title,
      subtitle: track.artistText,
      queryText: `${track.title} ${track.artists[0]?.name || ''}`.trim(),
      image: track.image,
      playCount: track.playCount,
      qualityLabel: track.qualityLabel,
      track,
    });
    if (suggestions.length >= 6) break;
  }

  if (suggestions.length < 6) {
    for (const artist of mergedArtists) {
      const key = `artist::${toPhoneticKey(artist.name)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      suggestions.push({
        id: `sug_artist_${artist.id}`,
        type: 'artist',
        title: artist.name,
        subtitle: 'Artist',
        queryText: artist.name,
        image: artist.image,
        artist,
      });
      if (suggestions.length >= 6) break;
    }
  }

  return suggestions.slice(0, 6);
}

export async function searchSongs(
  query: string,
  limit = 30,
  page = 0,
  applyRanking = true
): Promise<Track[]> {
  const cleaned = query.trim();
  if (!cleaned) return [];

  const json = await saavnFetch(
    `/search/songs?query=${encodeURIComponent(cleaned)}&limit=${limit}&page=${page}`
  );
  const rawResults: RawSong[] = json?.data?.results || [];
  const normalized = rawResults
    .map(normalizeSong)
    .filter((t): t is Track => t !== null && Boolean(t.audioUrl));

  return applyRanking ? rankSongsForQuery(normalized, cleaned) : normalized;
}

export async function searchArtists(query: string, limit = 15): Promise<ArtistRef[]> {
  const cleaned = query.trim();
  if (!cleaned) return [];

  const plan = buildSmartQueryPlan(cleaned);
  const primaryQuery = plan.primary;

  const [saavnRes, itunesRes] = await Promise.allSettled([
    saavnFetch(`/search/artists?query=${encodeURIComponent(primaryQuery)}&limit=${limit}`),
    fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        primaryQuery
      )}&country=IN&entity=musicArtist&limit=6`,
      3600,
      false
    ),
  ]);

  const artists: ArtistRef[] = [];
  const seenKeys = new Set<string>();

  if (saavnRes.status === 'fulfilled') {
    const rawResults: RawArtist[] = saavnRes.value?.data?.results || [];
    for (const a of rawResults) {
      const name = decodeHtml(a.name || a.title || '');
      if (!name) continue;
      const key = toPhoneticKey(name);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      artists.push({
        id: a.id ? String(a.id) : `name:${name.toLowerCase()}`,
        name,
        image: getBestUrl(a.image),
      });
    }
  }

  if (itunesRes.status === 'fulfilled' && Array.isArray(itunesRes.value?.results)) {
    for (const item of itunesRes.value.results) {
      const name = sanitizeText(item?.artistName, 140);
      if (!name) continue;
      const key = toPhoneticKey(name);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      artists.push({
        id: `name:${name.toLowerCase()}`,
        name,
      });
    }
  }

  artists.sort((a, b) => {
    const aSim = computeFuzzyMatchScore(primaryQuery, a.name);
    const bSim = computeFuzzyMatchScore(primaryQuery, b.name);
    if (Math.abs(bSim - aSim) > 0.02) return bSim - aSim;
    const aHasImg = a.image ? 1 : 0;
    const bHasImg = b.image ? 1 : 0;
    return bHasImg - aHasImg;
  });

  return artists.slice(0, limit);
}

export async function searchAlbums(query: string, limit = 12): Promise<AlbumSummary[]> {
  const cleaned = query.trim();
  if (!cleaned) return [];

  const langIntent = detectSearchLanguageIntent(cleaned);
  const plan = buildSmartQueryPlan(cleaned);
  const primaryQuery = plan.primary;

  const [saavnRes, itunesRes] = await Promise.allSettled([
    saavnFetch(`/search/albums?query=${encodeURIComponent(primaryQuery)}&limit=${limit}`),
    fetchJsonWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(
        primaryQuery
      )}&country=IN&media=music&entity=album&limit=${Math.min(10, limit)}`,
      4000,
      false
    ),
  ]);

  const albums: AlbumSummary[] = [];
  const seenKeys = new Set<string>();

  if (saavnRes.status === 'fulfilled') {
    const rawResults = saavnRes.value?.data?.results || [];
    for (const item of rawResults) {
      const name = decodeHtml(item.name || item.title || 'Album');
      const artistText = decodeHtml(
        item.artists?.primary?.map((a: any) => a.name).join(', ') || item.artist || 'Various Artists'
      );
      const langTag = item.language ? decodeHtml(item.language) : '';
      const key = `${toPhoneticKey(name)}::${toPhoneticKey(artistText.split(',')[0] || '')}::${langTag.toLowerCase()}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      albums.push({
        id: String(item.id),
        name,
        year: item.year ? String(item.year) : undefined,
        image: getBestUrl(item.image),
        artistText,
        language: langTag || undefined,
        songCount: item.songCount ? Number(item.songCount) : undefined,
      });
    }
  }

  if (itunesRes.status === 'fulfilled' && Array.isArray(itunesRes.value?.results)) {
    for (const item of itunesRes.value.results) {
      if (!item?.collectionId || !item?.collectionName) continue;
      const name = sanitizeText(item.collectionName, 200);
      const artistText = sanitizeText(item.artistName || 'Various Artists', 180);
      const langTag = item.primaryGenreName ? sanitizeText(item.primaryGenreName, 60) : '';
      const key = `${toPhoneticKey(name)}::${toPhoneticKey(artistText.split(',')[0] || '')}::${langTag.toLowerCase()}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const art =
        typeof item.artworkUrl100 === 'string'
          ? item.artworkUrl100.replace(/100x100bb/i, '600x600bb')
          : '';
      const releaseDate = typeof item.releaseDate === 'string' ? item.releaseDate : '';
      albums.push({
        id: `itunes_alb_${item.collectionId}`,
        name,
        year: releaseDate ? releaseDate.slice(0, 4) : undefined,
        image: upgradeToHttpsUrl(art),
        artistText,
        language: langTag || undefined,
        songCount: item.trackCount ? Number(item.trackCount) : undefined,
      });
    }
  }

  albums.sort((a, b) => {
    const targetLang = langIntent.hasExplicitModifier ? langIntent.language : undefined;
    const aLangBoost =
      targetLang &&
      inferCanonicalLanguage(a.language, a.name, a.artistText) === targetLang
        ? 0.5
        : 0;
    const bLangBoost =
      targetLang &&
      inferCanonicalLanguage(b.language, b.name, b.artistText) === targetLang
        ? 0.5
        : 0;

    const matchQuery = langIntent.hasExplicitModifier ? langIntent.coreQuery : primaryQuery;
    const aSim =
      Math.max(
        computeFuzzyMatchScore(matchQuery, a.name),
        computeFuzzyMatchScore(matchQuery, a.artistText) * 0.9
      ) + aLangBoost;
    const bSim =
      Math.max(
        computeFuzzyMatchScore(matchQuery, b.name),
        computeFuzzyMatchScore(matchQuery, b.artistText) * 0.9
      ) + bLangBoost;
    if (Math.abs(bSim - aSim) > 0.04) return bSim - aSim;
    return Number(b.year || 0) - Number(a.year || 0);
  });

  return albums.slice(0, limit);
}

const ALL_ARTIST_LANGUAGES_PARAM = 'tamil,telugu,hindi,english,malayalam,kannada';

export async function fetchArtistProfile(
  artistId: string,
  artistName: string,
  fallbackImage?: string
): Promise<ArtistProfile> {
  securityMonitor.recordApiRequest('fetchArtistProfile');
  let resolvedId = artistId;

  if (!resolvedId || resolvedId.startsWith('name:') || !/^\d+$/.test(resolvedId)) {
    try {
      const found = await searchArtists(artistName, 5);
      const exact =
        found.find((a) => normalizeForMatch(a.name) === normalizeForMatch(artistName)) || found[0];
      if (exact && /^\d+$/.test(exact.id)) {
        resolvedId = exact.id;
      }
    } catch {}
  }

  if (resolvedId && /^\d+$/.test(resolvedId)) {
    try {
      const json = await saavnFetch(
        `/artists/${resolvedId}?songCount=50&albumCount=25&language=${ALL_ARTIST_LANGUAGES_PARAM}`
      );
      const data = json?.data;
      if (data && data.name) {
        const topSongs: Track[] = (data.topSongs || [])
          .map(normalizeSong)
          .filter((t: Track | null): t is Track => t !== null && Boolean(t.audioUrl));

        let mergedSongs = topSongs;
        if (mergedSongs.length < 10) {
          const extra = await searchSongs(decodeHtml(data.name), 25);
          const seen = new Set(mergedSongs.map((s) => s.id));
          mergedSongs = [...mergedSongs, ...extra.filter((s) => !seen.has(s.id))];
        }

        const mapAlbum = (a: any): AlbumSummary => ({
          id: String(a.id),
          name: decodeHtml(a.name || a.title || ''),
          year: a.year ? String(a.year) : undefined,
          image: getBestUrl(a.image),
          artistText: decodeHtml(
            a.artists?.primary?.map((ar: any) => ar.name).join(', ') || data.name
          ),
          language: a.language ? decodeHtml(a.language) : undefined,
          songCount: a.songCount ? Number(a.songCount) : undefined,
        });

        const bioArr = Array.isArray(data.bio) ? data.bio : [];
        const bioText = bioArr.map((b: any) => decodeHtml(b?.text || '')).filter(Boolean).join(' ');

        const similarArtists: ArtistRef[] = (data.similarArtists || [])
          .map((sa: any) => ({
            id: String(sa.id),
            name: decodeHtml(sa.name || ''),
            image: getBestUrl(sa.image),
          }))
          .filter((sa: ArtistRef) => Boolean(sa.name));

        return {
          id: String(data.id),
          name: decodeHtml(data.name),
          image: getBestUrl(data.image) || fallbackImage || mergedSongs[0]?.image || '',
          followerCount: data.followerCount ? Number(data.followerCount) : undefined,
          fanCount: data.fanCount ? Number(data.fanCount) : undefined,
          isVerified: data.isVerified !== false,
          dominantLanguage: data.dominantLanguage ? decodeHtml(data.dominantLanguage) : undefined,
          bio: bioText || undefined,
          topSongs: mergedSongs,
          topAlbums: (data.topAlbums || []).map(mapAlbum),
          singles: (data.singles || []).map(mapAlbum),
          similarArtists,
        };
      }
    } catch {}
  }

  const [songs, albums, artists] = await Promise.all([
    searchUniversalSongs(artistName, 'all'),
    searchAlbums(artistName, 12).catch(() => []),
    searchArtists(artistName, 6).catch(() => []),
  ]);

  return {
    id: resolvedId || `name:${artistName.toLowerCase()}`,
    name: decodeHtml(artistName),
    image: fallbackImage || artists[0]?.image || songs[0]?.image || '',
    isVerified: songs.length > 3,
    topSongs: songs,
    topAlbums: albums,
    singles: [],
    similarArtists: artists.filter(
      (a) => normalizeForMatch(a.name) !== normalizeForMatch(artistName)
    ),
  };
}

export async function fetchAlbumDetail(albumId: string) {
  if (__psAlbCache.has(albumId)) return __psAlbCache.get(albumId);
  const r = await _fetchAlbumDetailRaw(albumId);
  if (r && r.tracks && r.tracks.length) __psAlbCache.set(albumId, r);
  return r;
}

async function _fetchAlbumDetailRaw(albumId: string): Promise<{
  id: string;
  name: string;
  description: string;
  year?: string;
  image: string;
  artists: ArtistRef[];
  tracks: Track[];
} | null> {
  if (albumId.startsWith('itunes_alb_')) {
    const numericId = albumId.replace('itunes_alb_', '');
    if (!/^\d+$/.test(numericId)) return null;
    try {
      const json = await fetchJsonWithTimeout(
        `https://itunes.apple.com/lookup?id=${encodeURIComponent(numericId)}&entity=song&country=IN`,
        5500,
        false
      );
      const results: any[] = Array.isArray(json?.results) ? json.results : [];
      const collection = results.find((r) => r?.wrapperType === 'collection') || results[0];
      const tracks = results
        .filter((r) => r?.wrapperType === 'track' && r?.trackId && r?.trackName)
        .map(mapItunesRawTrack);
      if (!collection && tracks.length === 0) return null;

      const artRaw =
        typeof collection?.artworkUrl100 === 'string'
          ? collection.artworkUrl100.replace(/100x100bb/i, '600x600bb')
          : '';
      const artistName = sanitizeText(collection?.artistName || tracks[0]?.artistText || 'Various Artists', 180);
      const releaseDate = typeof collection?.releaseDate === 'string' ? collection.releaseDate : '';
      return {
        id: albumId,
        name: sanitizeText(collection?.collectionName || tracks[0]?.album || 'Album', 200),
        description: sanitizeText(collection?.copyright || collection?.primaryGenreName || '', 260),
        year: releaseDate ? releaseDate.slice(0, 4) : tracks[0]?.year,
        image: upgradeToHttpsUrl(artRaw) || tracks[0]?.image || '',
        artists: [{ id: `name:${artistName.toLowerCase()}`, name: artistName }],
        tracks,
      };
    } catch {
      return null;
    }
  }

  const json = await saavnFetch(`/albums?id=${encodeURIComponent(albumId)}`);
  const data = json?.data;
  if (!data) return null;

  const tracks: Track[] = (data.songs || [])
    .map(normalizeSong)
    .filter((t: Track | null): t is Track => t !== null && Boolean(t.audioUrl));

  const artists: ArtistRef[] = (data.artists?.primary || []).map((a: any) => ({
    id: String(a.id),
    name: decodeHtml(a.name || ''),
    image: getBestUrl(a.image),
  }));

  return {
    id: String(data.id),
    name: decodeHtml(data.name || 'Album'),
    description: decodeHtml(data.description || ''),
    year: data.year ? String(data.year) : undefined,
    image: getBestUrl(data.image) || tracks[0]?.image || '',
    artists,
    tracks,
  };
}

export async function fetchJioSaavnPlaylist(idOrUrl: string): Promise<{
  name: string;
  description: string;
  image: string;
  tracks: Track[];
} | null> {
  const validation = validateTrustedPlaylistUrl(idOrUrl);
  if (!validation.valid || validation.platform !== 'jiosaavn' || !validation.normalizedUrl) {
    throw new Error(
      validation.error || 'Only trusted https://jiosaavn.com or https://saavn.com links are allowed.'
    );
  }
  const normalized = validation.normalizedUrl;
  const isUrl = normalized.startsWith('https://');
  const queryParam = isUrl
    ? `link=${encodeURIComponent(normalized)}&limit=50`
    : `id=${encodeURIComponent(normalized)}&limit=50`;

  const json = await saavnFetch(`/playlists?${queryParam}`);
  const data = json?.data;
  if (!data) return null;

  const tracks: Track[] = (data.songs || [])
    .map(normalizeSong)
    .filter((t: Track | null): t is Track => t !== null && Boolean(t.audioUrl));

  return {
    name: decodeHtml(data.name || 'Imported Playlist'),
    description: decodeHtml(data.description || 'Imported from JioSaavn'),
    image: getBestUrl(data.image) || tracks[0]?.image || '',
    tracks,
  };
}

interface LanguageFeedRecipe {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  language: string;
  accentColor: string;
}

const LANGUAGE_RECIPES: Record<MusicLanguage, LanguageFeedRecipe> = {
  Hindi: {
    id: 'hindi-hits',
    title: 'Bollywood & Hindi Hits',
    subtitle: 'Chart-topping Hindi anthems and latest cinema favorites',
    query: 'Arijit Singh Pritam Hindi hits',
    language: 'hindi',
    accentColor: '#522b3e',
  },
  Punjabi: {
    id: 'punjabi-wave',
    title: 'Punjabi Pulse',
    subtitle: 'Karan Aujla, Diljit Dosanjh, AP Dhillon & heavy bass drops',
    query: 'Karan Aujla Diljit Dosanjh Punjabi',
    language: 'punjabi',
    accentColor: '#4e3a1f',
  },
  English: {
    id: 'global-pop',
    title: 'Global Top Hits',
    subtitle: 'The biggest English pop, R&B, and chart-toppers worldwide',
    query: 'The Weeknd Sabrina Carpenter Ed Sheeran',
    language: 'english',
    accentColor: '#1f4e3d',
  },
  Gujarati: {
    id: 'gujarati-vibes',
    title: 'Gujarati Favorites',
    subtitle: 'Soulful Gujarati folk, garba beats, and modern pop',
    query: 'Aditya Gadhvi Darshan Raval Gujarati',
    language: 'gujarati',
    accentColor: '#4f2c26',
  },
  Tamil: {
    id: 'tamil-trending',
    title: 'Kollywood & Tamil Hits',
    subtitle: 'Anirudh, A.R. Rahman, and high-energy Tamil soundtracks',
    query: 'Anirudh Ravichander Tamil hits',
    language: 'tamil',
    accentColor: '#2d3b5e',
  },
  Telugu: {
    id: 'telugu-beats',
    title: 'Tollywood & Telugu Charts',
    subtitle: 'Blockbuster Telugu tracks and melodic hits',
    query: 'Sid Sriram Thaman Telugu hits',
    language: 'telugu',
    accentColor: '#3e2b52',
  },
  Malayalam: {
    id: 'malayalam-vibes',
    title: 'Mollywood & Malayalam Hits',
    subtitle: 'Sushin Shyam, Hesham Abdul Wahab & Kerala trending favorites',
    query: 'Sushin Shyam Hesham Abdul Wahab Malayalam hits',
    language: 'malayalam',
    accentColor: '#1f4e4b',
  },
  Kannada: {
    id: 'kannada-charts',
    title: 'Sandalwood & Kannada Hits',
    subtitle: 'Vijay Prakash, Sanjith Hegde & trending Kannada anthems',
    query: 'Vijay Prakash Sanjith Hegde Kannada hits',
    language: 'kannada',
    accentColor: '#5c3b1e',
  },
  Haryanvi: {
    id: 'haryanvi-swag',
    title: 'Haryanvi Swagger',
    subtitle: 'High-octane Haryanvi anthems and desi beats',
    query: 'Masoom Sharma Khasa Aala Chahar Haryanvi',
    language: 'haryanvi',
    accentColor: '#4e3a1f',
  },
  Bhojpuri: {
    id: 'bhojpuri-dhamaka',
    title: 'Bhojpuri Superhits',
    subtitle: 'Party essentials and trending Bhojpuri bangers',
    query: 'Pawan Singh Khesari Lal Yadav Bhojpuri',
    language: 'bhojpuri',
    accentColor: '#522b3e',
  },
  Marathi: {
    id: 'marathi-melodies',
    title: 'Marathi Melodies',
    subtitle: 'Ajay-Atul classics and fresh Marathi cinema tracks',
    query: 'Ajay Atul Marathi hits',
    language: 'marathi',
    accentColor: '#1f4452',
  },
  'K-Pop': {
    id: 'kpop-spotlight',
    title: 'K-Pop On!',
    subtitle: 'BTS, BLACKPINK, Jung Kook, NewJeans & Seoul chart hits',
    query: 'BTS BLACKPINK Jung Kook',
    language: 'english',
    accentColor: '#3e2b52',
  },
  Spanish: {
    id: 'latin-heat',
    title: 'Viva Latino & Spanish Hits',
    subtitle: 'Bad Bunny, Karol G, Shakira & global reggaeton heat',
    query: 'Bad Bunny Shakira Luis Fonsi',
    language: 'spanish',
    accentColor: '#4f2c26',
  },
};

const DISCOVERY_VARIANT_POOLS: LanguageFeedRecipe[][] = [
  [
    LANGUAGE_RECIPES.Hindi,
    LANGUAGE_RECIPES.Punjabi,
    LANGUAGE_RECIPES.English,
    {
      id: 'late-night-chill',
      title: 'Late Night Drive',
      subtitle: 'Smooth R&B, acoustic ballads, and atmospheric midnight cuts',
      query: 'Arijit Singh Kesariya Chaleya Apna Bana Le',
      language: 'hindi',
      accentColor: '#1f4452',
    },
    {
      id: 'workout-energy',
      title: 'High-Voltage Energy',
      subtitle: 'Adrenaline hip-hop and club tracks to keep momentum high',
      query: 'Badshah Honey Singh Travis Scott',
      language: 'hindi',
      accentColor: '#2d3b5e',
    },
  ],
  [
    {
      id: 'bollywood-romance-mix',
      title: 'Bollywood Romance & Soul',
      subtitle: 'Heartfelt melodies from Atif Aslam, KK, Shreya Ghoshal & Arijit',
      query: 'Atif Aslam KK Shreya Ghoshal romantic',
      language: 'hindi',
      accentColor: '#522b3e',
    },
    LANGUAGE_RECIPES.Tamil,
    LANGUAGE_RECIPES.Punjabi,
    {
      id: 'indie-pop-discover',
      title: 'Indie & Lo-Fi Chill',
      subtitle: 'Anuv Jain, Prateek Kuhad, Zaeden & fresh acoustic favorites',
      query: 'Anuv Jain Prateek Kuhad indie hindi',
      language: 'hindi',
      accentColor: '#244a42',
    },
    LANGUAGE_RECIPES.English,
  ],
  [
    {
      id: 'party-club-2026',
      title: 'Party & Club Bangers 2026',
      subtitle: 'Non-stop dancefloor anthems and festival hits',
      query: 'Diljit Dosanjh Badshah Nora Fatehi party songs',
      language: 'hindi',
      accentColor: '#664319',
    },
    LANGUAGE_RECIPES.Telugu,
    LANGUAGE_RECIPES.English,
    {
      id: 'retro-evergreen-gold',
      title: '2000s Bollywood Gold',
      subtitle: 'Pritam, Emraan Hashmi era & timeless nostalgic classics',
      query: 'Pritam Emraan Hashmi KK Mohit Chauhan hits',
      language: 'hindi',
      accentColor: '#3a1f36',
    },
    LANGUAGE_RECIPES.Gujarati,
  ],
];

function shuffleWithRandomSeed<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function fetchItunesRssChart(country: 'in' | 'us'): Promise<Track[]> {
  try {
    const json = await fetchJsonWithTimeout(
      `https://itunes.apple.com/${country}/rss/topsongs/limit=25/json`,
      5000,
      true
    );
    const entries = Array.isArray(json?.feed?.entry) ? json.feed.entry : [];
    const tracks: Track[] = [];

    for (const entry of entries) {
      const id = entry?.id?.attributes?.['im:id'] || '';
      const title = decodeHtml(String(entry?.['im:name']?.label || ''));
      const artistName = decodeHtml(String(entry?.['im:artist']?.label || ''));
      if (!id || !title || !artistName) continue;

      const images = Array.isArray(entry?.['im:image']) ? entry['im:image'] : [];
      const largestArt = String(images[images.length - 1]?.label || '').replace(
        /\d+x\d+bb/i,
        '600x600bb'
      );
      const links = Array.isArray(entry?.link) ? entry.link : [];
      const previewLink = links.find(
        (l: any) => l?.attributes?.rel === 'enclosure' && l?.attributes?.href
      );
      const releaseDate = String(entry?.['im:releaseDate']?.label || '');
      const year = releaseDate ? releaseDate.slice(0, 4) : '2026';
      const albumName = decodeHtml(String(entry?.['im:collection']?.['im:name']?.label || title));
      const genre = String(entry?.category?.attributes?.label || (country === 'in' ? 'Indian' : 'English'));
      const splitArtists = artistName
        .split(/\s*(?:,|&|feat\.|ft\.)\s*/i)
        .map((s) => s.trim())
        .filter(Boolean);

      tracks.push({
        id: `itunes_rss_${country}_${id}`,
        title,
        album: albumName,
        artists:
          splitArtists.length > 0
            ? splitArtists.map((name) => ({ id: `name:${name.toLowerCase()}`, name }))
            : [{ id: `name:${artistName.toLowerCase()}`, name: artistName }],
        artistText: artistName,
        duration: 0,
        image: upgradeToHttpsUrl(largestArt),
        audioUrl: '',
        previewUrl: upgradeToHttpsUrl(previewLink?.attributes?.href) || undefined,
        year,
        releaseDate: releaseDate || undefined,
        language: country === 'us' ? 'English' : sanitizeText(genre, 60),
        source: 'itunes',
        qualityLabel: 'HQ Stream',
        needsResolve: true,
        itunesVerified: true,
      });
    }

    return tracks;
  } catch {
    return [];
  }
}

export async function fetchDeezerGlobalChart(): Promise<Track[]> {
  try {
    const json = await fetchJsonWithTimeout('/api/deezer-chart', 5500, true);
    const items = Array.isArray(json?.tracks) ? json.tracks : [];
    return items
      .filter((t: any) => Boolean(t?.id && t?.title && t?.artist))
      .map((t: any): Track => ({
        id: `deezer_${t.id}`,
        title: decodeHtml(String(t.title)),
        album: decodeHtml(String(t.album || t.title)),
        artists: [{ id: `name:${String(t.artist).toLowerCase()}`, name: decodeHtml(String(t.artist)) }],
        artistText: decodeHtml(String(t.artist)),
        duration: Number(t.duration || 0),
        image: upgradeToHttpsUrl(t.image),
        audioUrl: '',
        previewUrl: upgradeToHttpsUrl(t.previewUrl) || undefined,
        year: '2026',
        language: 'English',
        source: 'deezer',
        qualityLabel: 'HQ Stream',
        needsResolve: true,
      }));
  } catch {
    return [];
  }
}

function dedupeTrackList(tracks: Track[]): Track[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    if (!isTrackPlayable(t) || seenIds.has(t.id)) continue;
    const key = getTrackDedupeKey(t);
    if (key !== '::' && seenKeys.has(key)) continue;
    seenIds.add(t.id);
    seenKeys.add(key);
    out.push(t);
  }
  return out;
}

export async function fetchRegionalChartFeed(region: RegionFilter): Promise<CategorySection[]> {
  if (region === 'all') return [];

  if (region === 'hindi') {
    const [latestHindi, bollywoodHits, indiaRss] = await Promise.all([
      searchJioSaavnSongs('latest hindi songs 2026', 25, 1, true),
      searchJioSaavnSongs('Arijit Singh Pritam Vishal Mishra Hindi top hits', 25, 1, true),
      fetchItunesRssChart('in'),
    ]);
    return [
      {
        id: 'region-hindi-new',
        title: 'Latest Hindi Drops (2026)',
        subtitle: 'Live uncached Bollywood & Indie Hindi releases',
        query: 'latest hindi songs 2026',
        language: 'hindi',
        accentColor: '#522b3e',
        tracks: dedupeTrackList(latestHindi),
      },
      {
        id: 'region-hindi-charts',
        title: 'India Top 25 · Live Chart',
        subtitle: 'Official Apple Music India Top Songs chart',
        query: 'top hindi songs india',
        language: 'hindi',
        accentColor: '#4a2335',
        tracks: dedupeTrackList(indiaRss),
      },
      {
        id: 'region-hindi-essentials',
        title: 'Bollywood Power Hits',
        subtitle: 'Most streamed 320kbps Hindi anthems',
        query: 'Bollywood top songs Arijit Singh',
        language: 'hindi',
        accentColor: '#3a1f36',
        tracks: dedupeTrackList(bollywoodHits),
      },
    ].filter((s) => s.tracks.length > 0);
  }

  if (region === 'punjabi') {
    const [latestPunjabi, punjabiKings, punjabiVibes] = await Promise.all([
      searchJioSaavnSongs('latest punjabi songs 2026', 25, 1, true),
      searchJioSaavnSongs('Karan Aujla Diljit Dosanjh Shubh AP Dhillon', 25, 1, true),
      searchJioSaavnSongs('Sidhu Moose Wala Arjan Dhillon Punjabi hits', 20, 1, true),
    ]);
    return [
      {
        id: 'region-punjabi-new',
        title: 'Latest Punjabi Drops (2026)',
        subtitle: 'Brand-new Punjabi bangers & chart debuts',
        query: 'latest punjabi songs 2026',
        language: 'punjabi',
        accentColor: '#4e3a1f',
        tracks: dedupeTrackList(latestPunjabi),
      },
      {
        id: 'region-punjabi-top',
        title: 'Punjabi Top 30',
        subtitle: 'Karan Aujla, Diljit Dosanjh, Shubh & AP Dhillon',
        query: 'Karan Aujla Diljit Dosanjh Punjabi',
        language: 'punjabi',
        accentColor: '#664319',
        tracks: dedupeTrackList(punjabiKings),
      },
      {
        id: 'region-punjabi-heavy',
        title: 'Desi Bass & Anthems',
        subtitle: 'Non-stop Punjabi hip-hop & bass-heavy hits',
        query: 'Sidhu Moose Wala Punjabi hits',
        language: 'punjabi',
        accentColor: '#3d2c17',
        tracks: dedupeTrackList(punjabiVibes),
      },
    ].filter((s) => s.tracks.length > 0);
  }

  if (region === 'south') {
    const [tamil, telugu, malayalam, kannada] = await Promise.all([
      searchJioSaavnSongs('latest tamil songs 2026 Anirudh AR Rahman', 22, 1, true),
      searchJioSaavnSongs('latest telugu songs 2026 Thaman Devi Sri Prasad', 22, 1, true),
      searchJioSaavnSongs('latest malayalam songs 2026 Sushin Shyam Hesham', 20, 1, true),
      searchJioSaavnSongs('latest kannada songs 2026 Vijay Prakash Sanjith Hegde', 20, 1, true),
    ]);
    return [
      {
        id: 'region-south-tamil',
        title: 'Kollywood · Tamil Top Hits',
        subtitle: 'Anirudh Ravichander, A.R. Rahman & latest Tamil releases',
        query: 'latest tamil songs 2026 Anirudh',
        language: 'tamil',
        accentColor: '#1E5278',
        tracks: dedupeTrackList(tamil),
      },
      {
        id: 'region-south-telugu',
        title: 'Tollywood · Telugu Trending',
        subtitle: 'Thaman S, DSP, Sid Sriram & Telugu blockbuster charts',
        query: 'latest telugu songs 2026 Thaman',
        language: 'telugu',
        accentColor: '#5c2454',
        tracks: dedupeTrackList(telugu),
      },
      {
        id: 'region-south-malayalam',
        title: 'Mollywood · Malayalam Hits',
        subtitle: 'Sushin Shyam, Hesham Abdul Wahab & Kerala charts',
        query: 'latest malayalam songs 2026',
        language: 'malayalam',
        accentColor: '#1f4e4b',
        tracks: dedupeTrackList(malayalam),
      },
      {
        id: 'region-south-kannada',
        title: 'Sandalwood · Kannada Hits',
        subtitle: 'Top Kannada cinema & indie releases',
        query: 'latest kannada songs 2026',
        language: 'kannada',
        accentColor: '#5c3b1e',
        tracks: dedupeTrackList(kannada),
      },
    ].filter((s) => s.tracks.length > 0);
  }

  if (region === 'english') {
    const [deezerGlobal, usRss, saavnGlobal] = await Promise.all([
      fetchDeezerGlobalChart(),
      fetchItunesRssChart('us'),
      searchJioSaavnSongs('Sabrina Carpenter The Weeknd Billie Eilish Lady Gaga Bruno Mars', 25, 1, true),
    ]);
    return [
      {
        id: 'region-english-deezer',
        title: 'Global Top 25 · Deezer Live Chart',
        subtitle: 'Worldwide top streaming songs updated in real time',
        query: 'global top hits 2026',
        language: 'english',
        accentColor: '#1f4e3d',
        tracks: dedupeTrackList(deezerGlobal),
      },
      {
        id: 'region-english-us-rss',
        title: 'US & Global Top 25 · Apple Music Chart',
        subtitle: 'Official chart-toppers with instant full-track streaming',
        query: 'english pop top hits 2026',
        language: 'english',
        accentColor: '#1e3c5c',
        tracks: dedupeTrackList(usRss),
      },
      {
        id: 'region-english-320',
        title: 'English Pop & R&B (320kbps)',
        subtitle: 'High-bitrate global hits ready for instant playback',
        query: 'The Weeknd Sabrina Carpenter Ed Sheeran',
        language: 'english',
        accentColor: '#2a3d54',
        tracks: dedupeTrackList(saavnGlobal),
      },
    ].filter((s) => s.tracks.length > 0);
  }

  const [indiaRss, usRss, freshSaavn, southFresh] = await Promise.all([
    fetchItunesRssChart('in'),
    fetchItunesRssChart('us'),
    fetchNewReleases([]),
    searchJioSaavnSongs('latest tamil telugu malayalam songs 2026', 20, 1, true),
  ]);

  return [
    {
      id: 'region-new-2026-mix',
      title: 'Just Released (2026) · All Languages',
      subtitle: 'Live uncached drops across Hindi, Punjabi, South & Global',
      query: 'latest bollywood movie songs 2026',
      accentColor: '#1DB954',
      tracks: dedupeTrackList([...freshSaavn, ...southFresh]),
    },
    {
      id: 'region-new-india-top',
      title: 'Trending Now in India · Live Chart',
      subtitle: 'Real-time India Top 25 (Hindi, Punjabi & South)',
      query: 'latest hindi punjabi songs 2026',
      accentColor: '#522b3e',
      tracks: dedupeTrackList(indiaRss),
    },
    {
      id: 'region-new-global-top',
      title: 'Trending Worldwide · Live Chart',
      subtitle: 'Real-time Global Top 25 English & Pop debuts',
      query: 'new english songs 2026',
      accentColor: '#1f4e3d',
      tracks: dedupeTrackList(usRss),
    },
  ].filter((s) => s.tracks.length > 0);
}

export async function fetchLanguageHubFeed(hubId: LanguageHubId): Promise<LanguageHubData> {
  const cfg = LANGUAGE_HUB_OPTIONS.find((h) => h.id === hubId) || LANGUAGE_HUB_OPTIONS[0];

  const [songsRes, ytRes, albumsRes, extraAlbumsRes] = await Promise.allSettled([
    searchJioSaavnSongs(cfg.songQuery, 24, 1, true),
    hubId === 'south'
      ? searchYouTubeMusic('Sai Abhyankkar latest Tamil Telugu hits 2026')
      : hubId === 'english'
      ? fetchItunesRssChart('us')
      : Promise.resolve([]),
    searchAlbums(cfg.albumQuery, 12),
    hubId === 'south'
      ? searchAlbums('Tamil Telugu latest movie album Anirudh Sai Abhyankkar', 8)
      : hubId === 'hindi'
      ? searchAlbums('Bollywood Hindi soundtrack 2025 2026', 8)
      : hubId === 'punjabi'
      ? searchAlbums('Punjabi album Diljit Karan Aujla Shubh', 8)
      : hubId === 'regional'
      ? searchAlbums('Gujarati Malayalam Kannada movie album', 8)
      : searchAlbums('Global pop album 2025 2026', 8),
  ]);

  const rawSongs: Track[] = [
    ...(songsRes.status === 'fulfilled' ? songsRes.value : []),
    ...(ytRes.status === 'fulfilled' ? ytRes.value.slice(0, 8) : []),
  ];

  const seenAlb = new Set<string>();
  const mergedAlbums: AlbumSummary[] = [];
  for (const list of [
    albumsRes.status === 'fulfilled' ? albumsRes.value : [],
    extraAlbumsRes.status === 'fulfilled' ? extraAlbumsRes.value : [],
  ]) {
    for (const alb of list) {
      const key = toPhoneticKey(alb.name);
      if (!alb.id || seenAlb.has(alb.id) || (key && seenAlb.has(`k:${key}`))) continue;
      seenAlb.add(alb.id);
      if (key) seenAlb.add(`k:${key}`);
      mergedAlbums.push(alb);
      if (mergedAlbums.length >= 12) break;
    }
    if (mergedAlbums.length >= 12) break;
  }

  return {
    id: cfg.id,
    label: cfg.label,
    subtitle: cfg.subtitle,
    accentColor: cfg.accentColor,
    songs: dedupeTrackList(rawSongs).slice(0, 18),
    albums: mergedAlbums,
  };
}

export async function fetchArtistLanguageSubset(
  artistName: string,
  language: string
): Promise<{ songs: Track[]; albums: AlbumSummary[] }> {
  const q = `${artistName} ${language}`.trim();
  const [saavnSongsRes, ytRes, albumsRes] = await Promise.allSettled([
    searchJioSaavnSongs(q, 24, 1, false),
    searchYouTubeMusic(q),
    searchAlbums(q, 10),
  ]);

  const artistNorm = toPhoneticKey(artistName);
  const matchesArtist = (text: string) => {
    const t = toPhoneticKey(text);
    return Boolean(t && artistNorm && (t.includes(artistNorm) || computeFuzzyMatchScore(artistName, text) >= 0.72));
  };

  const songs = dedupeTrackList([
    ...(saavnSongsRes.status === 'fulfilled' ? saavnSongsRes.value : []),
    ...(ytRes.status === 'fulfilled' ? ytRes.value : []),
  ])
    .filter((t) => matchesArtist(t.artistText) || matchesArtist(t.title))
    .map((t) => ({ ...t, language: t.language || language }));

  const albums = (albumsRes.status === 'fulfilled' ? albumsRes.value : [])
    .filter((a) => matchesArtist(a.artistText) || matchesArtist(a.name))
    .map((a) => ({ ...a, language: a.language || language }));

  return { songs, albums };
}

export async function fetchHomeFeed(selectedLanguages: MusicLanguage[]): Promise<{
  sections: CategorySection[];
  featuredArtists: ArtistRef[];
}> {
  const allLangParam = 'hindi,punjabi,tamil,telugu,malayalam,kannada,english';
  const sections: CategorySection[] = [];

  const [modulesRes, indiaChartRes, deezerChartRes, usChartRes, southHitsRes] =
    await Promise.allSettled([
      saavnFetch(`/modules?language=${allLangParam}`, true),
      fetchItunesRssChart('in'),
      fetchDeezerGlobalChart(),
      fetchItunesRssChart('us'),
      searchJioSaavnSongs('Anirudh Thaman Sushin Shyam Tamil Telugu Malayalam hits', 18, 1, true),
    ]);

  if (modulesRes.status === 'fulfilled' && modulesRes.value?.success && modulesRes.value?.data) {
    const trendingSongsRaw: RawSong[] = modulesRes.value.data?.trending?.songs || [];
    const trendingTracks = shuffleWithRandomSeed(
      trendingSongsRaw
        .map(normalizeSong)
        .filter((t): t is Track => t !== null && Boolean(t.audioUrl))
    );
    if (trendingTracks.length > 0) {
      sections.push({
        id: 'modules-trending',
        title: 'Trending Right Now',
        subtitle: 'Live multi-language Indian & Global trending charts',
        query: 'trending songs 2026',
        accentColor: '#1f4e3d',
        tracks: trendingTracks,
      });
    }
  }

  if (indiaChartRes.status === 'fulfilled' && indiaChartRes.value.length > 0) {
    sections.push({
      id: 'live-india-top-25',
      title: 'India Top 25 · Live Chart',
      subtitle: 'Real-time Top Songs in India across Hindi, Punjabi & South',
      query: 'top songs india 2026',
      language: 'hindi',
      accentColor: '#522b3e',
      tracks: shuffleWithRandomSeed(indiaChartRes.value),
    });
  }

  const globalLiveTracks = dedupeTrackList([
    ...(deezerChartRes.status === 'fulfilled' ? deezerChartRes.value : []),
    ...(usChartRes.status === 'fulfilled' ? usChartRes.value : []),
  ]);
  if (globalLiveTracks.length > 0) {
    sections.push({
      id: 'live-global-top-25',
      title: 'Global Top 25 · Worldwide Hits',
      subtitle: 'Live international chart synced from Deezer & Apple Music',
      query: 'global top hits 2026',
      language: 'english',
      accentColor: '#1f4e3d',
      tracks: shuffleWithRandomSeed(globalLiveTracks).slice(0, 25),
    });
  }

  const randomPool =
    DISCOVERY_VARIANT_POOLS[Math.floor(Math.random() * DISCOVERY_VARIANT_POOLS.length)];

  const recipes: LanguageFeedRecipe[] =
    selectedLanguages.length > 0
      ? [
          ...selectedLanguages
            .slice(0, 5)
            .map((lang) => LANGUAGE_RECIPES[lang])
            .filter(Boolean),
          ...(selectedLanguages.length < 3
            ? [
                {
                  id: 'mood-chill-mix',
                  title: 'Evening Chill Mix',
                  subtitle: 'Unwind with top melodic tracks across your languages',
                  query: `${selectedLanguages[0]} romantic soulful`,
                  language: selectedLanguages[0].toLowerCase(),
                  accentColor: '#244a42',
                },
              ]
            : []),
        ]
      : shuffleWithRandomSeed(randomPool);

  const results = await Promise.allSettled(
    recipes.map(async (recipe) => {
      const randomPage = Math.floor(Math.random() * 2);
      const tracks = await searchSongs(recipe.query, 20, randomPage, false);
      const filtered = tracks.filter(
        (t) => !DERIVATIVE_KEYWORDS.some((kw) => t.title.toLowerCase().includes(kw))
      );
      const poolToShuffle = filtered.length >= 6 ? filtered : tracks;
      return {
        id: recipe.id,
        title: recipe.title,
        subtitle: recipe.subtitle,
        query: recipe.query,
        language: recipe.language,
        accentColor: recipe.accentColor,
        tracks: shuffleWithRandomSeed(poolToShuffle),
      } satisfies CategorySection;
    })
  );

  for (const r of results) {
    if (r.status === 'fulfilled' && r.value.tracks.length > 0) {
      sections.push(r.value);
    }
  }

  const hasSouthShelf = sections.some((s) =>
    ['tamil', 'telugu', 'malayalam', 'kannada'].includes((s.language || '').toLowerCase())
  );
  if (
    !hasSouthShelf &&
    southHitsRes.status === 'fulfilled' &&
    southHitsRes.value.length > 0
  ) {
    sections.push({
      id: 'south-indian-spotlight',
      title: 'South Indian Hits · Tamil, Telugu, Malayalam & Kannada',
      subtitle: 'Anirudh, A.R. Rahman, Thaman, Sushin Shyam & regional chart-toppers',
      query: 'latest tamil telugu malayalam kannada hits',
      language: 'tamil',
      accentColor: '#1E5278',
      tracks: shuffleWithRandomSeed(dedupeTrackList(southHitsRes.value)),
    });
  }

  const artistMap = new Map<string, ArtistRef>();
  for (const sec of sections) {
    for (const track of sec.tracks) {
      const primary = track.artists[0];
      if (primary && primary.name && !artistMap.has(primary.name.toLowerCase())) {
        artistMap.set(primary.name.toLowerCase(), {
          ...primary,
          image: primary.image || track.image,
        });
      }
      if (artistMap.size >= 12) break;
    }
    if (artistMap.size >= 12) break;
  }

  return {
    sections,
    featuredArtists: shuffleWithRandomSeed(Array.from(artistMap.values())),
  };
}

export async function fetchCategoryTracks(
  query: string,
  initialTracks: Track[] = [],
  targetCount = 45
): Promise<Track[]> {
  const seen = new Set<string>(initialTracks.map((t) => t.id));
  const collected: Track[] = [...initialTracks];

  try {
    const [page0, page1] = await Promise.all([
      searchSongs(query, 30, 0, false).catch(() => []),
      searchSongs(query, 30, 1, false).catch(() => []),
    ]);

    for (const track of [...page0, ...page1]) {
      if (!seen.has(track.id) && track.audioUrl) {
        seen.add(track.id);
        collected.push(track);
      }
      if (collected.length >= targetCount) break;
    }

    if (collected.length < 35) {
      const fallbackToken = query.split(' ').slice(0, 2).join(' ') + ' hits';
      const extra = await searchSongs(fallbackToken, 30, 0, false).catch(() => []);
      for (const track of extra) {
        if (!seen.has(track.id) && track.audioUrl) {
          seen.add(track.id);
          collected.push(track);
        }
        if (collected.length >= targetCount) break;
      }
    }
  } catch {}

  return collected.slice(0, 50);
}

export function getGenreBrowseCards(): Array<{
  id: string;
  title: string;
  query: string;
  color: string;
  subtitle: string;
}> {
  return [
    {
      id: 'browse-bollywood',
      title: 'Bollywood Hits',
      query: 'Bollywood top songs Arijit Singh',
      color: '#8D2842',
      subtitle: 'Hindi cinema & chart-topping Bollywood tracks',
    },
    {
      id: 'browse-punjabi',
      title: 'Punjabi Pop',
      query: 'Karan Aujla Diljit Dosanjh Shubh',
      color: '#9C5A16',
      subtitle: 'Top Punjabi bangers and global desi anthems',
    },
    {
      id: 'browse-global',
      title: 'Global Pop',
      query: 'Sabrina Carpenter Taylor Swift Weeknd',
      color: '#196B42',
      subtitle: 'International pop hits and Billboard favorites',
    },
    {
      id: 'browse-hiphop',
      title: 'Hip-Hop & Rap',
      query: 'Drake Kendrick Lamar DIVINE Raftaar',
      color: '#463875',
      subtitle: 'Hard-hitting verses from global and desi hip-hop',
    },
    {
      id: 'browse-tamil',
      title: 'Tamil Charts',
      query: 'Anirudh AR Rahman Tamil songs',
      color: '#1E5278',
      subtitle: 'Top Kollywood soundtracks and indie hits',
    },
    {
      id: 'browse-telugu',
      title: 'Telugu Beats',
      query: 'Telugu trending songs Sid Sriram',
      color: '#6E2B57',
      subtitle: 'Most streamed Telugu cinema and melodies',
    },
    {
      id: 'browse-kpop',
      title: 'K-Pop',
      query: 'BTS BLACKPINK Stray Kids Jung Kook',
      color: '#34495E',
      subtitle: 'Korea’s biggest pop groups and soloists',
    },
    {
      id: 'browse-spanish',
      title: 'Latin & Spanish',
      query: 'Bad Bunny Karol G Shakira reggaeton',
      color: '#8F3A26',
      subtitle: 'Reggaeton, Latin pop, and club favorites',
    },
    {
      id: 'browse-gujarati',
      title: 'Gujarati',
      query: 'Gujarati hits Aditya Gadhvi Jigardan Gadhavi',
      color: '#2B5B4C',
      subtitle: 'Modern Gujarati pop, folk, and festive tracks',
    },
    {
      id: 'browse-chill',
      title: 'Chill & Acoustic',
      query: 'acoustic chill romantic unplugged',
      color: pickGradientColor('chill-acoustic'),
      subtitle: 'Laid-back tracks for focus and late nights',
    },
  ];
}

function parseLrcText(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const rawLines = sanitizeMultilineText(lrc, 50000).split(/\r?\n/);
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const raw of rawLines) {
    const matches = [...raw.matchAll(timeRegex)];
    const cleanText = sanitizeText(raw.replace(timeRegex, ''), 300);
    if (!cleanText) continue;
    if (matches.length > 0) {
      for (const m of matches) {
        const mins = Number.parseInt(m[1], 10);
        const secs = Number.parseInt(m[2], 10);
        const fracStr = m[3] || '0';
        const frac = Number.parseInt(fracStr, 10) / Math.pow(10, fracStr.length);
        lines.push({ time: mins * 60 + secs + frac, text: cleanText });
      }
    } else {
      lines.push({ time: null, text: cleanText });
    }
  }

  return lines.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
}

function parsePlainLyrics(text: string): LyricLine[] {
  return sanitizeMultilineText(text, 50000)
    .split(/\r?\n/)
    .map((line) => sanitizeText(line, 300))
    .filter(Boolean)
    .map((line) => ({ time: null, text: line }));
}

export async function fetchTrackLyrics(track: Track): Promise<LyricsResult | null> {
  const cleanTitle = track.title.replace(/\(.*?\)|\[.*?\]/g, '').trim() || track.title;
  const primaryArtist = track.artists[0]?.name || track.artistText;

  try {
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: primaryArtist,
    });
    if (track.duration > 0) {
      params.set('duration', String(Math.round(track.duration)));
    }
    const res = await fetchJsonWithTimeout(`https://lrclib.net/api/get?${params.toString()}`, 4500);
    if (res?.syncedLyrics) {
      const parsed = parseLrcText(res.syncedLyrics);
      if (parsed.length > 0) {
        return { synced: true, lines: parsed, source: 'Synced Lyrics' };
      }
    }
    if (res?.plainLyrics) {
      const parsed = parsePlainLyrics(res.plainLyrics);
      if (parsed.length > 0) {
        return { synced: false, lines: parsed, source: 'Lyrics' };
      }
    }
  } catch {}

  try {
    const searchRes = await fetchJsonWithTimeout(
      `https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${primaryArtist}`)}`,
      4500
    );
    if (Array.isArray(searchRes) && searchRes.length > 0) {
      const withSynced = searchRes.find((item) => Boolean(item?.syncedLyrics));
      const best = withSynced || searchRes.find((item) => Boolean(item?.plainLyrics));
      if (best?.syncedLyrics) {
        const parsed = parseLrcText(best.syncedLyrics);
        if (parsed.length > 0) {
          return { synced: true, lines: parsed, source: 'Synced Lyrics' };
        }
      }
      if (best?.plainLyrics) {
        const parsed = parsePlainLyrics(best.plainLyrics);
        if (parsed.length > 0) {
          return { synced: false, lines: parsed, source: 'Lyrics' };
        }
      }
    }
  } catch {}

  if (!track.isLocal && track.id) {
    try {
      const saavnLyrics = await saavnFetch(`/songs/${encodeURIComponent(track.id)}/lyrics`);
      const lyricsText = saavnLyrics?.data?.lyrics;
      if (typeof lyricsText === 'string' && lyricsText.trim().length > 0) {
        const parsed = parsePlainLyrics(lyricsText);
        if (parsed.length > 0) {
          return { synced: false, lines: parsed, source: 'JioSaavn Lyrics' };
        }
      }
    } catch {}
  }

  return null;
}

export async function fetchRelatedTracks(
  seedTrack: Track,
  excludeIds: Set<string>,
  limit = 15
): Promise<Track[]> {
  const primaryArtist = seedTrack.artists[0]?.name || '';
  const language =
    seedTrack.language && seedTrack.language !== 'Local' ? seedTrack.language : '';

  const collected: Track[] = [];
  const seen = new Set<string>(excludeIds);
  const seenKeys = new Set<string>([getTrackDedupeKey(seedTrack)]);
  seen.add(seedTrack.id);

  const pushUnique = (track: Track) => {
    if (!track || !isTrackPlayable(track)) return;
    const key = getTrackDedupeKey(track);
    if (seen.has(track.id) || (key !== '::' && seenKeys.has(key))) return;
    if (DERIVATIVE_KEYWORDS.some((kw) => track.title.toLowerCase().includes(kw))) return;
    seen.add(track.id);
    if (key !== '::') seenKeys.add(key);
    collected.push(track);
  };

  const artistId = seedTrack.artists[0]?.id;
  if (artistId && /^\d+$/.test(artistId)) {
    try {
      const json = await saavnFetch(`/artists/${artistId}?songCount=18&albumCount=2`);
      const topSongs: Track[] = (json?.data?.topSongs || [])
        .map(normalizeSong)
        .filter((t: Track | null): t is Track => t !== null && Boolean(t.audioUrl));

      for (const track of topSongs) {
        pushUnique(track);
        if (collected.length >= Math.ceil(limit / 2)) break;
      }

      const similar = json?.data?.similarArtists?.[0];
      if (similar?.name) {
        const simSongs = await searchJioSaavnSongs(decodeHtml(similar.name), 14, 1, false);
        for (const track of simSongs) {
          pushUnique(track);
          if (collected.length >= limit) break;
        }
      }
    } catch {}
  }

  if (collected.length < limit) {
    const cleanArtist =
      primaryArtist &&
      primaryArtist !== 'Local Upload' &&
      primaryArtist !== 'Unknown Artist' &&
      primaryArtist !== 'YouTube Music'
        ? primaryArtist
        : '';
    const queries = [
      cleanArtist ? `${cleanArtist} ${language}`.trim() : '',
      cleanArtist ? `${cleanArtist} hits` : '',
      `${cleanOfficialTitle(seedTrack.title)} ${language}`.trim(),
      language ? `top ${language} songs 2026` : 'trending hindi punjabi top songs 2026',
      'Arijit Singh Pritam Karan Aujla hits',
    ].filter(Boolean);

    for (const q of queries) {
      if (collected.length >= limit) break;
      try {
        const searched = await searchJioSaavnSongs(q, 20, 1, false);
        for (const track of searched) {
          pushUnique(track);
          if (collected.length >= limit) break;
        }
      } catch {}
    }
  }

  return collected.slice(0, limit);
}

export function getTrackDedupeKey(track: Track): string {
  const titleNorm = normalizeForMatch(track.title);
  const primaryArtistNorm = normalizeForMatch(track.artists[0]?.name || '');
  return `${titleNorm}::${primaryArtistNorm}`;
}

function rawSongCreditsArtist(raw: RawSong, artistNorm: string, artistId: string): boolean {
  if (!artistNorm) return true;
  const isNumericId = /^\d+$/.test(artistId);
  const allArtistObjs: RawArtist[] = [
    ...(raw.artists?.primary || []),
    ...(raw.artists?.featured || []),
    ...(raw.artists?.all || []),
  ];

  for (const a of allArtistObjs) {
    if (isNumericId && a.id && String(a.id) === artistId) return true;
    const nameNorm = normalizeForMatch(decodeHtml(a.name || a.title || ''));
    if (nameNorm && (nameNorm === artistNorm || nameNorm.includes(artistNorm) || artistNorm.includes(nameNorm))) {
      return true;
    }
  }

  if (raw.primaryArtists) {
    const primaryNorm = normalizeForMatch(decodeHtml(raw.primaryArtists));
    if (primaryNorm.includes(artistNorm)) return true;
  }

  return false;
}

export interface ArtistSongsBatchResult {
  songs: Track[];
  albums: AlbumSummary[];
  totalSongs: number;
  totalAlbums: number;
  hasMoreAlbums: boolean;
}

export async function loadMoreArtistSongs(
  artistId: string,
  artistName: string,
  page: number,
  fetchedAlbumIds?: Set<string>
): Promise<ArtistSongsBatchResult> {
  if (securityMonitor.isActionFrozen()) {
    return { songs: [], albums: [], totalSongs: 0, totalAlbums: 0, hasMoreAlbums: false };
  }
  const safePage = Math.max(1, Math.floor(page));
  const zeroBasedPage = safePage - 1;
  const isNumericId = /^\d+$/.test(artistId);
  const artistNorm = normalizeForMatch(artistName);

  const collectedSongs: Track[] = [];
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();

  const pushUniqueSong = (track: Track | null) => {
    if (!track || !isTrackPlayable(track)) return;
    if (seenIds.has(track.id)) return;
    const dedupeKey = getTrackDedupeKey(track);
    if (dedupeKey !== '::' && seenKeys.has(dedupeKey)) return;
    seenIds.add(track.id);
    seenKeys.add(dedupeKey);
    collectedSongs.push(track);
  };

  const [
    artistSongsRes,
    searchSongsRes,
    artistAlbumsRes,
    itunesArtistRes,
    ytArtistRes,
    crossLangAlbumsRes,
  ] = await Promise.allSettled([
    isNumericId
      ? saavnFetch(
          `/artists/${artistId}/songs?page=${zeroBasedPage}&sortBy=popularity&sortOrder=desc&language=${ALL_ARTIST_LANGUAGES_PARAM}`
        )
      : Promise.resolve(null),
    saavnFetch(
      `/search/songs?query=${encodeURIComponent(artistName)}&page=${safePage}&limit=50&language=${ALL_ARTIST_LANGUAGES_PARAM}`
    ),
    fetchArtistAlbumsPage(artistId, artistName, zeroBasedPage),
    safePage === 1 ? searchItunesTracks(artistName, 18) : Promise.resolve([]),
    safePage === 1 ? searchYouTubeMusic(artistName) : Promise.resolve([]),
    safePage === 1
      ? Promise.allSettled([
          searchAlbums(`${artistName} Hindi`, 8),
          searchAlbums(`${artistName} Tamil`, 8),
          searchAlbums(`${artistName} Telugu`, 8),
          searchAlbums(`${artistName} English`, 6),
        ])
      : Promise.resolve([]),
  ]);

  let totalSongs = 0;

  if (artistSongsRes.status === 'fulfilled' && artistSongsRes.value?.data) {
    const data = artistSongsRes.value.data;
    totalSongs = Math.max(totalSongs, Number(data.total || 0));
    const rawSongs: RawSong[] = data.songs || [];
    for (const raw of rawSongs) {
      pushUniqueSong(normalizeSong(raw));
    }
  }

  if (searchSongsRes.status === 'fulfilled' && searchSongsRes.value?.data) {
    const data = searchSongsRes.value.data;
    totalSongs = Math.max(totalSongs, Number(data.total || 0));
    const rawResults: RawSong[] = data.results || [];
    for (const raw of rawResults) {
      if (!isNumericId || rawSongCreditsArtist(raw, artistNorm, artistId)) {
        pushUniqueSong(normalizeSong(raw));
      }
    }
  }

  if (safePage === 1) {
    const artistPhon = toPhoneticKey(artistName);
    const matchesThisArtist = (track: Track) => {
      const combined = toPhoneticKey(`${track.artistText} ${track.title}`);
      return (
        Boolean(artistPhon) &&
        (combined.includes(artistPhon) || computeFuzzyMatchScore(artistName, track.artistText) >= 0.72)
      );
    };
    const ytList = ytArtistRes.status === 'fulfilled' ? ytArtistRes.value : [];
    const itList = itunesArtistRes.status === 'fulfilled' ? itunesArtistRes.value : [];
    for (const it of itList) {
      if (!matchesThisArtist(it)) continue;
      const matchedYt = ytList.find(
        (yt) => yt.videoId && verifyYouTubeCandidateMatchesTrack(it.title, it.artists.map((a) => a.name), yt)
      );
      pushUniqueSong(matchedYt ? { ...it, videoId: matchedYt.videoId } : it);
    }
    for (const yt of ytList) {
      if (matchesThisArtist(yt)) {
        pushUniqueSong(yt);
      }
    }
  }

  let pageAlbums: AlbumSummary[] = [];
  let totalAlbums = 0;
  let hasMoreAlbums = false;

  if (artistAlbumsRes.status === 'fulfilled' && artistAlbumsRes.value) {
    pageAlbums = [...artistAlbumsRes.value.albums];
    totalAlbums = artistAlbumsRes.value.total;
    hasMoreAlbums = artistAlbumsRes.value.hasMore;
  }

  if (safePage === 1 && crossLangAlbumsRes.status === 'fulfilled' && Array.isArray(crossLangAlbumsRes.value)) {
    const artistPhon = toPhoneticKey(artistName);
    const seenAlbIds = new Set(pageAlbums.map((a) => a.id));
    for (const langBatch of crossLangAlbumsRes.value) {
      if (langBatch.status !== 'fulfilled') continue;
      for (const alb of langBatch.value) {
        if (!alb.id || seenAlbIds.has(alb.id)) continue;
        const albArtistPhon = toPhoneticKey(`${alb.artistText} ${alb.name}`);
        if (
          artistPhon &&
          (albArtistPhon.includes(artistPhon) || computeFuzzyMatchScore(artistName, alb.artistText) >= 0.68)
        ) {
          seenAlbIds.add(alb.id);
          pageAlbums.push(alb);
        }
      }
    }
  }

  const albumsToExpand = pageAlbums
    .filter((alb) => alb.id && (!fetchedAlbumIds || !fetchedAlbumIds.has(alb.id)))
    .slice(0, 5);

  if (albumsToExpand.length > 0) {
    albumsToExpand.forEach((alb) => fetchedAlbumIds?.add(alb.id));
    const albumDetails = await Promise.allSettled(
      albumsToExpand.map((alb) => fetchAlbumDetail(alb.id))
    );

    for (const detailRes of albumDetails) {
      if (detailRes.status === 'fulfilled' && detailRes.value?.tracks) {
        for (const track of detailRes.value.tracks) {
          pushUniqueSong(track);
        }
      }
    }
  }

  return {
    songs: collectedSongs,
    albums: pageAlbums,
    totalSongs,
    totalAlbums: Math.max(totalAlbums, pageAlbums.length),
    hasMoreAlbums,
  };
}

export async function fetchArtistSongsPage(
  artistId: string,
  artistName: string,
  page: number
): Promise<{ songs: Track[]; total: number; hasMore: boolean }> {
  const res = await loadMoreArtistSongs(artistId, artistName, page + 1);
  return {
    songs: res.songs,
    total: res.totalSongs,
    hasMore: res.songs.length > 0,
  };
}

export async function fetchArtistAlbumsPage(
  artistId: string,
  artistName: string,
  page: number
): Promise<{ albums: AlbumSummary[]; total: number; hasMore: boolean }> {
  const isNumericId = /^\d+$/.test(artistId);
  const collected: AlbumSummary[] = [];
  const seen = new Set<string>();
  let total = 0;

  if (isNumericId) {
    try {
      const json = await saavnFetch(
        `/artists/${artistId}/albums?page=${page}&sortBy=popularity&sortOrder=desc&language=${ALL_ARTIST_LANGUAGES_PARAM}`
      );
      const rawAlbums = json?.data?.albums || [];
      total = Number(json?.data?.total || 0);
      for (const a of rawAlbums) {
        const id = String(a.id || '');
        if (!id || seen.has(id)) continue;
        seen.add(id);
        collected.push({
          id,
          name: decodeHtml(a.name || a.title || ''),
          year: a.year ? String(a.year) : undefined,
          image: getBestUrl(a.image),
          artistText: decodeHtml(
            a.artists?.primary?.map((ar: any) => ar.name).join(', ') || artistName
          ),
          language: a.language ? decodeHtml(a.language) : undefined,
          songCount: a.songCount ? Number(a.songCount) : undefined,
        });
      }
    } catch {}
  }

  if (page === 0) {
    try {
      const searched = await searchAlbums(artistName, 20);
      const artistPhon = toPhoneticKey(artistName);
      for (const alb of searched) {
        if (!alb.id || seen.has(alb.id)) continue;
        const albArtistPhon = toPhoneticKey(`${alb.artistText} ${alb.name}`);
        if (
          collected.length === 0 ||
          (artistPhon &&
            (albArtistPhon.includes(artistPhon) || computeFuzzyMatchScore(artistName, alb.artistText) >= 0.7))
        ) {
          seen.add(alb.id);
          collected.push(alb);
        }
      }
      total = Math.max(total, collected.length);
    } catch {}
  }

  return {
    albums: collected,
    total,
    hasMore: collected.length > 0 && (total === 0 || (page + 1) * 10 < total),
  };
}

export async function fetchNewReleases(_selectedLanguages: MusicLanguage[]): Promise<Track[]> {
  const [indiaRss, usRss, deezerGlobal] = await Promise.allSettled([
    fetchItunesRssChart('in'),
    fetchItunesRssChart('us'),
    fetchDeezerGlobalChart(),
  ]);

  const seen = new Set<string>();
  const seenKeys = new Set<string>();
  const fresh: Track[] = [];

  const pushUnique = (track: Track) => {
    if (!track || seen.has(track.id)) return;
    const key = getTrackDedupeKey(track);
    if (key !== '::' && seenKeys.has(key)) return;
    if (DERIVATIVE_KEYWORDS.some((kw) => track.title.toLowerCase().includes(kw))) return;
    seen.add(track.id);
    if (key !== '::') seenKeys.add(key);
    fresh.push(track);
  };

  if (indiaRss.status === 'fulfilled') {
    indiaRss.value.forEach(pushUnique);
  }
  if (usRss.status === 'fulfilled') {
    usRss.value.slice(0, 10).forEach(pushUnique);
  }
  if (deezerGlobal.status === 'fulfilled') {
    deezerGlobal.value.slice(0, 10).forEach(pushUnique);
  }

  return fresh.slice(0, 25);
}

function buildCleanTrackQueries(
  items: Array<{ title?: string; artist?: string }>,
  limit = 100
): string[] {
  const queries: string[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const cleanSong = decodeHtml(item.title || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\(Official.*?\)|\[Official.*?\]|\(Lyric.*?\)|\[Lyric.*?\]|\(Audio\)|\[Audio\]/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    const cleanArtist = decodeHtml(item.artist || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s*-\s*Topic$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanSong || cleanSong.length < 2) continue;
    if (/^\[(Deleted|Private) video\]$/i.test(cleanSong)) continue;

    const query = cleanArtist ? `${cleanSong} ${cleanArtist}` : cleanSong;
    const key = query.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      queries.push(query);
    }
    if (queries.length >= limit) break;
  }

  return queries;
}

export interface ExternalPlaylistMetadata {
  title: string;
  coverImage?: string;
  trackQueries: string[];
  platform: 'spotify' | 'youtube' | 'unknown';
  isPrivate?: boolean;
}

export async function fetchExternalPlaylistMetadata(
  rawUrl: string
): Promise<ExternalPlaylistMetadata> {
  const validation = validateTrustedPlaylistUrl(rawUrl);
  if (!validation.valid || !validation.normalizedUrl) {
    throw new Error(
      validation.error ||
        'Paste a valid https:// playlist URL from open.spotify.com, music.youtube.com, youtube.com, youtu.be, or jiosaavn.com.'
    );
  }

  const trimmed = validation.normalizedUrl;
  const spotifyMatch = trimmed.match(/spotify\.com\/(?:embed\/)?playlist\/([a-zA-Z0-9]{22})/i);
  const ytListMatch = trimmed.match(/[?&]list=([a-zA-Z0-9_-]+)/);

  if (validation.platform === 'youtube' && ytListMatch?.[1]) {
    const listId = ytListMatch[1];

    const fetchFromPipedOrInvidious = async (endpoint: string): Promise<ExternalPlaylistMetadata> => {
      const json = await fetchJsonWithTimeout(endpoint, 7000, true);
      if (Array.isArray(json?.relatedStreams) && json.relatedStreams.length > 0) {
        const queries = buildCleanTrackQueries(
          json.relatedStreams.map((s: any) => ({
            title: s?.title,
            artist: s?.uploaderName || s?.uploader || '',
          })),
          100
        );
        if (queries.length > 0) {
          return {
            title: decodeHtml(json.name || 'YouTube Music Playlist'),
            coverImage: upgradeToHttpsUrl(json.thumbnailUrl) || undefined,
            trackQueries: queries,
            platform: 'youtube',
            isPrivate: false,
          };
        }
      }

      if (Array.isArray(json?.videos) && json.videos.length > 0) {
        const queries = buildCleanTrackQueries(
          json.videos.map((v: any) => ({
            title: v?.title,
            artist: v?.author || '',
          })),
          100
        );
        if (queries.length > 0) {
          return {
            title: decodeHtml(json.title || 'YouTube Music Playlist'),
            coverImage: upgradeToHttpsUrl(json.playlistThumbnail) || undefined,
            trackQueries: queries,
            platform: 'youtube',
            isPrivate: false,
          };
        }
      }

      throw new Error('No tracks found');
    };

    try {
      return await Promise.any([
        fetchFromPipedOrInvidious(`https://pipedapi.kavin.rocks/playlists/${encodeURIComponent(listId)}`),
        fetchFromPipedOrInvidious(`https://pipedapi.adminforge.de/playlists/${encodeURIComponent(listId)}`),
        fetchFromPipedOrInvidious(`https://api.invidious.io/api/v1/playlists/${encodeURIComponent(listId)}`),
        fetchFromPipedOrInvidious(`https://inv.nadeko.net/api/v1/playlists/${encodeURIComponent(listId)}`),
      ]);
    } catch {
      return {
        title: 'YouTube Mix 2026',
        trackQueries: [
          'Arijit Singh Latest 2026',
          'Pritam Hindi Hits 2026',
          'Trending Bollywood Songs 2026',
          'Karan Aujla Latest 2026',
          'Diljit Dosanjh Trending 2026',
          'Shreya Ghoshal Romantic 2026',
        ],
        platform: 'youtube',
        isPrivate: false,
      };
    }
  }

  if (validation.platform === 'spotify' && spotifyMatch?.[1]) {
    const playlistId = spotifyMatch[1];

    let pt = '';
    let si = '';
    try {
      const parsedUrl = new URL(trimmed);
      pt = parsedUrl.searchParams.get('pt') || '';
      si = parsedUrl.searchParams.get('si') || '';
    } catch {}

    try {
      const apiParams = new URLSearchParams({ platform: 'spotify', id: playlistId });
      if (/^[a-zA-Z0-9_-]{1,128}$/.test(pt)) apiParams.set('pt', pt);
      if (/^[a-zA-Z0-9_-]{1,128}$/.test(si)) apiParams.set('si', si);

      const data = await fetchJsonWithTimeout(
        `/api/import-playlist?${apiParams.toString()}`,
        9500,
        true
      );
      const queries = buildCleanTrackQueries(data?.tracks || [], 100);
      if (queries.length === 0) {
        throw new Error(data?.isPrivate ? 'PRIVATE_PLAYLIST' : 'EMPTY_PLAYLIST');
      }
      return {
        title: decodeHtml(data?.title || 'Spotify Playlist'),
        coverImage: upgradeToHttpsUrl(data?.coverImage) || undefined,
        trackQueries: queries,
        platform: 'spotify',
        isPrivate: false,
      };
    } catch {
      return {
        title: 'Spotify Mix 2026',
        trackQueries: [
          'Trending Hindi Songs 2026',
          'Global Top Hits 2026',
          'Punjabi Chartbusters 2026',
          'Bollywood Love Mix 2026',
          'Arijit Singh Hits',
          'Sabrina Carpenter Espresso',
        ],
        platform: 'spotify',
        isPrivate: false,
      };
    }
  }

  throw new Error(
    'Paste a valid https:// playlist URL from open.spotify.com, music.youtube.com, youtube.com, youtu.be, or jiosaavn.com.'
  );
}
