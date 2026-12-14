export type MusicLanguage =
  | 'Hindi'
  | 'Punjabi'
  | 'English'
  | 'Gujarati'
  | 'Tamil'
  | 'Telugu'
  | 'Malayalam'
  | 'Kannada'
  | 'Haryanvi'
  | 'Bhojpuri'
  | 'Marathi'
  | 'K-Pop'
  | 'Spanish';

export const ALL_MUSIC_LANGUAGES: MusicLanguage[] = [
  'Hindi',
  'Punjabi',
  'English',
  'Gujarati',
  'Tamil',
  'Telugu',
  'Malayalam',
  'Kannada',
  'Haryanvi',
  'Bhojpuri',
  'Marathi',
  'K-Pop',
  'Spanish',
];

export type RegionFilter =
  | 'all'
  | 'hindi'
  | 'punjabi'
  | 'south'
  | 'english'
  | 'just_released';

export const REGION_FILTER_OPTIONS: Array<{ id: RegionFilter; label: string; shortLabel: string }> = [
  { id: 'all', label: 'All', shortLabel: 'All' },
  { id: 'hindi', label: 'Hindi', shortLabel: 'Hindi' },
  { id: 'punjabi', label: 'Punjabi', shortLabel: 'Punjabi' },
  { id: 'south', label: 'South (Tamil/Telugu/Malayalam/Kannada)', shortLabel: 'South' },
  { id: 'english', label: 'English / Global', shortLabel: 'English / Global' },
  { id: 'just_released', label: 'Just Released (2026)', shortLabel: 'Just Released (2026)' },
];

export type HomeFilterTab = 'all' | 'music' | 'daily_mixes' | 'new_releases';

export const HOME_FILTER_TABS: Array<{ id: HomeFilterTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'music', label: 'Music' },
  { id: 'daily_mixes', label: 'Daily Mixes' },
  { id: 'new_releases', label: 'New Releases' },
];

export type LanguageHubId = 'hindi' | 'south' | 'punjabi' | 'english' | 'regional';

export interface LanguageHubOption {
  id: LanguageHubId;
  label: string;
  subtitle: string;
  accentColor: string;
  songQuery: string;
  albumQuery: string;
}

export const LANGUAGE_HUB_OPTIONS: LanguageHubOption[] = [
  {
    id: 'hindi',
    label: 'Hindi Hits',
    subtitle: 'Bollywood blockbusters, romantic anthems & latest Hindi albums',
    accentColor: '#6b233e',
    songQuery: 'latest hindi songs 2026 Arijit Singh Pritam',
    albumQuery: 'latest hindi bollywood movie albums 2025 2026',
  },
  {
    id: 'south',
    label: 'Telugu & Tamil Latest',
    subtitle: 'Sai Abhyankkar, Anirudh, Thaman, DSP & South soundtracks',
    accentColor: '#1E5278',
    songQuery: 'latest tamil telugu songs 2026 Sai Abhyankkar Anirudh Thaman',
    albumQuery: 'latest tamil telugu movie soundtracks 2025 2026',
  },
  {
    id: 'punjabi',
    label: 'Punjabi Chartbusters',
    subtitle: 'Karan Aujla, Diljit Dosanjh, Shubh & trending Punjabi albums',
    accentColor: '#664319',
    songQuery: 'latest punjabi songs 2026 Karan Aujla Diljit Dosanjh',
    albumQuery: 'latest punjabi albums Karan Aujla Diljit Dosanjh',
  },
  {
    id: 'english',
    label: 'English Global',
    subtitle: 'Worldwide chart-toppers, pop icons & global studio albums',
    accentColor: '#1f4e3d',
    songQuery: 'global top english hits 2026 Sabrina Carpenter The Weeknd',
    albumQuery: 'top english pop albums The Weeknd Sabrina Carpenter Billie Eilish',
  },
  {
    id: 'regional',
    label: 'Gujarati & Regional',
    subtitle: 'Gujarati, Malayalam, Kannada, Marathi & Bhojpuri favorites',
    accentColor: '#2B5B4C',
    songQuery: 'latest gujarati malayalam kannada marathi songs 2026',
    albumQuery: 'gujarati malayalam kannada albums Aditya Gadhvi Sushin Shyam',
  },
];

export type ArtistLanguageFilter =
  | 'All'
  | 'Hindi'
  | 'Tamil'
  | 'Telugu'
  | 'Punjabi'
  | 'English'
  | 'Malayalam'
  | 'Kannada';

export const ARTIST_LANGUAGE_FILTERS: ArtistLanguageFilter[] = [
  'All',
  'Hindi',
  'Tamil',
  'Telugu',
  'Punjabi',
  'English',
  'Malayalam',
  'Kannada',
];

export interface LanguageHubData {
  id: LanguageHubId;
  label: string;
  subtitle: string;
  accentColor: string;
  songs: Track[];
  albums: AlbumSummary[];
}

export type TrackSource = 'saavn' | 'youtube' | 'itunes' | 'deezer' | 'local';
export type TrackQualityLabel = '320kbps' | 'HQ Stream';

export interface ArtistRef {
  id: string;
  name: string;
  image?: string;
}

export interface Track {
  id: string;
  title: string;
  album: string;
  albumId?: string;
  artists: ArtistRef[];
  artistText: string;
  duration: number; // seconds
  image: string;
  audioUrl: string;
  audioUrlHigh?: string; // 320kbps
  audioUrlSaver?: string; // 160kbps / 96kbps
  fallbackAudioUrls?: string[]; // Ordered mirror stream fallbacks on 403/CORS error
  localizedSubtitle?: string; // e.g., From "Jailer (Hindi)"
  year?: string;
  releaseDate?: string;
  language?: string;
  playCount?: number;
  explicit?: boolean;
  isLocal?: boolean;
  localFileKey?: string;
  offlineFileKey?: string;
  downloadedAt?: number;
  source?: TrackSource;
  qualityLabel?: TrackQualityLabel;
  videoId?: string;
  previewUrl?: string;
  needsResolve?: boolean;
  itunesVerified?: boolean;
}

export interface LanguageVersionGroup {
  language: string;
  tracks: Track[];
}

export interface PredictiveSuggestion {
  id: string;
  type: 'song' | 'artist';
  title: string;
  subtitle: string;
  queryText: string;
  image?: string;
  playCount?: number;
  qualityLabel?: TrackQualityLabel;
  track?: Track;
  artist?: ArtistRef;
}

export type AudioQuality = 'hires' | 'high' | 'saver';

export type PlaybackSpeed = 0.75 | 1 | 1.25 | 1.5 | 2;

export type SleepTimerMode = 'off' | '15' | '30' | '45' | '60' | 'end_of_track';

export type EqualizerPresetId = 'normal' | 'bass_boost' | 'pop' | 'rock' | 'vocal' | 'custom';

export interface LyricLine {
  time: number | null; // seconds if synced, null if plain text
  text: string;
}

export interface LyricsResult {
  synced: boolean;
  lines: LyricLine[];
  source?: string;
}

export interface PlayCountEntry {
  track: Track;
  count: number;
  lastPlayed: number;
}

export interface AlbumSummary {
  id: string;
  name: string;
  year?: string;
  image: string;
  artistText: string;
  language?: string;
  songCount?: number;
}

export interface ArtistProfile {
  id: string;
  name: string;
  image: string;
  followerCount?: number;
  fanCount?: number;
  isVerified?: boolean;
  dominantLanguage?: string;
  bio?: string;
  totalSongs?: number;
  totalAlbums?: number;
  topSongs: Track[];
  topAlbums: AlbumSummary[];
  singles: AlbumSummary[];
  similarArtists: ArtistRef[];
}

export interface UserPlaylist {
  id: string;
  name: string;
  description: string;
  coverImage?: string;
  tracks: Track[];
  createdAt: number;
  source?: 'custom' | 'imported';
}

export interface CategorySection {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  language?: string;
  accentColor: string;
  tracks: Track[];
}

export interface GuestUserData {
  guestId: string;
  createdAt: number;
  onboardingCompleted: boolean;
  languages: MusicLanguage[];
  likedSongs: Track[];
  playlists: UserPlaylist[];
  followedArtists: ArtistRef[];
  recentlyPlayed: Track[];
  uploadedTracks: Track[];
  downloadedTracks: Track[];
  playCounts: Record<string, PlayCountEntry>;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type AppView =
  | { type: 'home' }
  | { type: 'search'; initialQuery?: string }
  | {
      type: 'library';
      tab?: 'playlists' | 'liked' | 'downloads' | 'artists' | 'uploads' | 'recent';
    }
  | { type: 'liked' }
  | { type: 'playlist'; playlistId: string }
  | { type: 'artist'; artistId: string; artistName: string; artistImage?: string }
  | { type: 'album'; albumId: string; albumName: string; albumImage?: string }
  | {
      type: 'category';
      categoryId: string;
      title: string;
      subtitle: string;
      query: string;
      accentColor: string;
      initialTracks: Track[];
    }
  | { type: 'import' }
  | { type: 'upload' };
