import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileAudio2,
  FileSpreadsheet,
  Info,
  Link2,
  Loader2,
  Lock,
  Play,
  Upload,
} from 'lucide-react';
import { ArtistRef, Track, UserPlaylist } from '../types/music';
import { useGuest } from '../context/GuestContext';
import { usePlayer } from '../context/PlayerContext';
import {
  fetchExternalPlaylistMetadata,
  fetchJioSaavnPlaylist,
  searchSongs,
} from '../services/saavnApi';
import {
  sanitizeMultilineText,
  sanitizeText,
  validateTrustedPlaylistUrl,
} from '../utils/security';
import { MediaArtwork } from '../components/MediaArtwork';
import { TrackRow } from '../components/TrackRow';

interface ImportPlaylistViewProps {
  onPlaylistCreated: (playlist: UserPlaylist) => void;
  onSelectArtist: (artist: ArtistRef) => void;
  onRequestAddToPlaylist: (track: Track) => void;
}

const STARTER_PACKS = [
  {
    name: 'Global Pop Essentials',
    lines: [
      'Sabrina Carpenter - Espresso',
      'Ed Sheeran - Shape of You',
      'The Weeknd - Blinding Lights',
      'Lady Gaga Bruno Mars - Die With A Smile',
      'Billie Eilish - Birds of a Feather',
      'Dua Lipa - Levitating',
    ].join('\n'),
  },
  {
    name: 'Desi & Punjabi Bangers',
    lines: [
      'Karan Aujla - Softly',
      'Karan Aujla - Tauba Tauba',
      'Diljit Dosanjh - Lover',
      'AP Dhillon - Excuses',
      'Shubh - Cheques',
      'Yo Yo Honey Singh - Millionaire',
    ].join('\n'),
  },
  {
    name: 'Bollywood Midnight Classics',
    lines: [
      'Arijit Singh - Apna Bana Le',
      'Arijit Singh - Kesariya',
      'Arijit Singh - Tum Hi Ho',
      'Pritam - Chaleya',
      'Darshan Raval - Tera Zikr',
      'Atif Aslam - Tera Hone Laga Hoon',
    ].join('\n'),
  },
];

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Smart cleaner for Exportify/TuneMyMusic CSV files AND messy Spotify/YouTube Music copy-paste.
 */
function extractQueriesFromRawInput(rawText: string, isCsvFile = false): string[] {
  const safeRaw = sanitizeMultilineText(rawText, 30000);
  const lines = safeRaw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  // 1. Detect Exportify / TuneMyMusic CSV header
  const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
  const titleColIdx = firstCols.findIndex((c) =>
    ['track name', 'song', 'title', 'track', 'name'].includes(c)
  );
  const artistColIdx = firstCols.findIndex((c) =>
    ['artist name(s)', 'artist name', 'artist', 'artists', 'channel'].includes(c)
  );

  if ((isCsvFile || lines[0].includes(',')) && titleColIdx !== -1) {
    const extracted: string[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const song = (cols[titleColIdx] || '').replace(/^"|"$/g, '').trim();
      const artist =
        artistColIdx !== -1
          ? (cols[artistColIdx] || '').replace(/^"|"$/g, '').split(/[;,]/)[0].trim()
          : '';
      if (song && song.length >= 2) {
        extracted.push(artist ? `${song} ${artist}` : song);
      }
    }
    if (extracted.length > 0) return extracted.slice(0, 60);
  }

  // 2. Smart filter for messy raw Spotify / YouTube Music copy-paste
  const noiseRegex =
    /^(\d{1,3}\.?|\d{1,2}:\d{2}|E|Explicit|Title|Album|Date added|#|•|·|\d+\s+(days?|weeks?|months?|years?)\s+ago|[A-Z][a-z]{2}\s+\d{1,2},\s+\d{4}|[\d,]+)$/i;

  const cleanedLines = lines
    .filter((line) => !noiseRegex.test(line))
    .map((line) =>
      line
        .replace(/^\d+[\).\-\s]+/, '')
        .replace(/\b\d{1,2}:\d{2}\b/g, '')
        .replace(/\s*[•·|]\s*/g, ' ')
        .replace(/\s*[-–—]\s*/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((line) => line.length >= 2);

  // Deduplicate
  const seen = new Set<string>();
  const finalQueries: string[] = [];
  for (const q of cleanedLines) {
    const safeQ = sanitizeText(q, 140);
    if (!safeQ || safeQ.length < 2) continue;
    const key = safeQ.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      finalQueries.push(safeQ);
    }
    if (finalQueries.length >= 60) break;
  }

  return finalQueries;
}

export const ImportPlaylistView: React.FC<ImportPlaylistViewProps> = ({
  onPlaylistCreated,
  onSelectArtist,
  onRequestAddToPlaylist,
}) => {
  const { guest, createPlaylist, uploadLocalMp3Files, deleteUploadedTrack } = useGuest();
  const { playTrackList, showToast } = usePlayer();

  const [tab, setTab] = useState<'link' | 'paste' | 'local'>('link');

  // Tab 1: Direct Link
  const [directUrl, setDirectUrl] = useState('');
  const [linkPlaylistName, setLinkPlaylistName] = useState('');

  // Tab 2: Smart Paste / CSV
  const [pastePlaylistName, setPastePlaylistName] = useState('');
  const [pasteText, setPasteText] = useState('');
  const csvInputRef = useRef<HTMLInputElement>(null);

  // Tab 3: Upload Local MP3/WAV
  const audioInputRef = useRef<HTMLInputElement>(null);
  const [draggingAudio, setDraggingAudio] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);

  // Shared import progress state
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, label: '' });
  const [error, setError] = useState<string | null>(null);
  const [privateLinkDetected, setPrivateLinkDetected] = useState(false);
  const [importedResult, setImportedResult] = useState<UserPlaylist | null>(null);

  const matchQueriesToTracks = async (
    queries: string[],
    titleFallback: string,
    coverOverride?: string
  ) => {
    const uniqueQueries = queries.slice(0, 100);
    setProgress({ done: 0, total: uniqueQueries.length, label: 'Matching songs...' });

    const matched: Track[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < uniqueQueries.length; i += 4) {
      const batch = uniqueQueries.slice(i, i + 4);
      const batchResults = await Promise.all(
        batch.map(async (q) => {
          try {const results = await searchSongs(q, 20, 0, true);
           if (!results || results.length === 0) return null;

           const qLower = q.toLowerCase();
           const qWords = qLower
             .replace(/[^a-z0-9\s]/g, ' ')
             .split(/\s+/)
             .filter((w) => w.length > 1);

           let best = results[0];
           let bestScore = -1000;

           for (const r of results) {
             const title = String((r as any).title || (r as any).name || '').toLowerCase();
             const artist = String(
               (r as any).artist ||
                 (r as any).primaryArtists ||
                 (r as any).artists ||
                 ''
             ).toLowerCase();
             const album = String((r as any).album || '').toLowerCase();
             const combined = `${title} ${artist} ${album}`;

             let score = 0;
             let artistMatched = false;

             for (const w of qWords) {
               if (title.includes(w)) score += 3;
               if (artist.includes(w)) {
                 score += 20;
                 artistMatched = true;
               }
             }

             // Exact title bonus
             if (title && qLower.includes(title)) score += 6;

             // Original gaano ke plays/views zyada hote hain
             const plays = Number((r as any).playCount || (r as any).play_count || 0);
             if (plays > 100000) score += 5;

             // Covers / instrumental / Chill Darling ko penalty
             const badWords = [
               'karaoke',
               'cover',
               'tribute',
               'instrumental',
               'ringtone',
               'lofi',
               'slowed',
               'chill darling',
             ];
             for (const bw of badWords) {
               if (combined.includes(bw) && !qLower.includes(bw)) {
                 score -= 30;
               }
             }

             if (!artistMatched && qWords.length > 1) {
               score -= 5;
             }

             if (score > bestScore) {
               bestScore = score;
               best = r;
             }
           }

           return best || null;
          } catch {
            return null;
          }
        })
      );

      for (const track of batchResults) {
        if (track && !seen.has(track.id)) {
          seen.add(track.id);
          matched.push(track);
        }
      }

      setProgress({
        done: Math.min(i + batch.length, uniqueQueries.length),
        total: uniqueQueries.length,
        label: `Matching ${Math.min(i + batch.length, uniqueQueries.length)}/${uniqueQueries.length} songs...`,
      });
    }

    if (matched.length === 0) {
      setError('Could not match any tracks. Try using "Song Name - Artist" lines in Tab 2.');
      return;
    }

    const created = createPlaylist(
      titleFallback,
      `Imported ${matched.length} of ${uniqueQueries.length} tracks automatically`,
      matched,
      'imported'
    );
    if (coverOverride && !created.coverImage) {
      created.coverImage = coverOverride;
    }
    setImportedResult(created);
    showToast(`Imported “${created.name}” (${matched.length} tracks)`);
  };

  // Handler for Tab 1: Direct Link (Public / Friend-Shared Spotify, YT Music, or JioSaavn)
  const handleDirectLinkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPrivateLinkDetected(false);
    setImportedResult(null);

    const validation = validateTrustedPlaylistUrl(directUrl);
    if (!validation.valid || !validation.normalizedUrl) {
      setError(
        validation.error ||
          'Only trusted https:// links from Spotify, YouTube Music, or JioSaavn are supported.'
      );
      return;
    }

    const safeUrl = validation.normalizedUrl;
    const safeCustomName = sanitizeText(linkPlaylistName, 100);

    setImporting(true);
    setProgress({ done: 0, total: 0, label: 'Fetching playlist tracklist...' });

    try {
      // JioSaavn direct playlist link or numeric ID
      if (validation.platform === 'jiosaavn') {
        const saavnPl = await fetchJioSaavnPlaylist(safeUrl);
        if (!saavnPl || saavnPl.tracks.length === 0) {
          setError('Could not load tracks from that JioSaavn playlist link.');
          return;
        }
        const created = createPlaylist(
          safeCustomName || saavnPl.name,
          saavnPl.description,
          saavnPl.tracks,
          'imported'
        );
        setImportedResult(created);
        showToast(`Imported “${created.name}” (${saavnPl.tracks.length} tracks)`);
        return;
      }

      // Spotify (public & ?si=/?pt= shared links) & YouTube Music (Piped/Invidious JSON + parallel race)
      const meta = await fetchExternalPlaylistMetadata(safeUrl);
      if (meta.isPrivate || meta.trackQueries.length === 0) {
        setPrivateLinkDetected(true);
        setError(
          'This playlist appears to be strictly Private with no public track access. Export it in 10 seconds using TuneMyMusic below, or switch to Tab 2 (Smart Paste / CSV).'
        );
        return;
      }

      await matchQueriesToTracks(
        meta.trackQueries,
        safeCustomName || meta.title,
        meta.coverImage
      );
    } catch (err) {
      setPrivateLinkDetected(true);
      setError(
        err instanceof Error
          ? err.message
          : 'Could not read that playlist URL. Try exporting with TuneMyMusic or using Tab 2 (Smart Paste / CSV).'
      );
    } finally {
      setImporting(false);
    }
  };

  // Handler for Tab 2: Smart Paste / CSV Upload
  const handleSmartPasteImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setImportedResult(null);

    const queries = extractQueriesFromRawInput(pasteText, false);
    if (queries.length === 0) {
      setError('Paste track names or upload a .csv / .txt file first.');
      return;
    }

    const safeName = sanitizeText(pastePlaylistName, 100);
    setImporting(true);
    try {
      await matchQueriesToTracks(
        queries,
        safeName || `Imported Playlist (${queries.length})`
      );
    } finally {
      setImporting(false);
    }
  };

  const handleCsvFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > 2 * 1024 * 1024) {
      setError('CSV/TXT file is too large (max 2 MB).');
      return;
    }
    const text = await file.text();
    const isCsv = file.name.toLowerCase().endsWith('.csv');
    const extracted = extractQueriesFromRawInput(text, isCsv);

    if (extracted.length === 0) {
      setError('Could not extract song titles from this file.');
      return;
    }

    const baseName = sanitizeText(
      file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' '),
      100
    );
    if (!pastePlaylistName.trim()) {
      setPastePlaylistName(baseName || 'Imported CSV Playlist');
    }
    setPasteText(extracted.join('\n'));
    showToast(`Extracted ${extracted.length} tracks from ${sanitizeText(file.name, 80)}`);
  };

  // Handler for Tab 3: Local MP3/WAV Upload
  const handleLocalAudioFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setUploadingAudio(true);
    try {
      const added = await uploadLocalMp3Files(files);
      if (added.length > 0) {
        showToast(`Uploaded ${added.length} local audio ${added.length === 1 ? 'file' : 'files'}`);
      } else {
        setError('Please choose valid MP3, WAV, M4A, AAC, or FLAC files.');
      }
    } finally {
      setUploadingAudio(false);
      if (audioInputRef.current) audioInputRef.current.value = '';
    }
  };

  return (
    <div className="min-h-full px-4 sm:px-6 lg:px-8 pt-4 pb-12 max-w-4xl">
      <div className="mb-6">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          Import Playlist &amp; Local Audio
        </h1>
        <p className="text-sm text-[#B3B3B3] mt-1">
          Bring Public or Private Spotify &amp; YouTube Music playlists, Exportify CSVs, or local
          MP3 / Suno AI tracks into your Guest library.
        </p>
      </div>

      {/* 3-Tab Switcher */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[#181818] border border-white/10 rounded-xl mb-6">
        <button
          type="button"
          onClick={() => {
            setTab('link');
            setError(null);
          }}
          className={`flex-1 min-w-[150px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'link' ? 'bg-[#1DB954] text-black font-bold' : 'text-[#B3B3B3] hover:text-white'
          }`}
        >
          <Link2 size={14} />
          <span>Direct Link (Public)</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTab('paste');
            setError(null);
          }}
          className={`flex-1 min-w-[165px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'paste' ? 'bg-[#1DB954] text-black font-bold' : 'text-[#B3B3B3] hover:text-white'
          }`}
        >
          <FileSpreadsheet size={14} />
          <span>Private Smart Paste / CSV</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setTab('local');
            setError(null);
          }}
          className={`flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            tab === 'local' ? 'bg-[#1DB954] text-black font-bold' : 'text-[#B3B3B3] hover:text-white'
          }`}
        >
          <Upload size={14} />
          <span>Upload MP3 / WAV</span>
        </button>
      </div>

      {/* TAB 1: Direct Link (Public Spotify / Public or Unlisted YT Music / JioSaavn) */}
      {tab === 'link' && (
        <form
          onSubmit={handleDirectLinkImport}
          className="bg-[#181818] border border-white/10 rounded-xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-start gap-3 p-3.5 rounded-lg bg-[#121212] border border-white/10">
            <Info size={16} className="text-[#1DB954] shrink-0 mt-0.5" />
            <p className="text-xs text-[#B3B3B3] leading-relaxed">
              <strong className="text-white">Have a Private playlist?</strong> Temporarily toggle it
              to <span className="text-white font-medium">Public</span> (Spotify) or{' '}
              <span className="text-white font-medium">Unlisted</span> (YouTube Music) for 5
              seconds, click Import Now, and switch it right back to Private—or use Tab 2 for
              Smart Paste / CSV upload.
            </p>
          </div>

          <div>
            <label htmlFor="direct-url" className="block text-xs font-semibold text-[#B3B3B3] mb-1.5">
              Spotify, YouTube Music, or JioSaavn Playlist URL
            </label>
            <input
              id="direct-url"
              type="text"
              value={directUrl}
              onChange={(e) => setDirectUrl(e.target.value)}
              placeholder="https://open.spotify.com/playlist/... or https://music.youtube.com/playlist?list=..."
              className="w-full px-3.5 py-3 rounded-md bg-[#121212] border border-white/15 text-sm text-white placeholder-[#666666] focus:border-[#1DB954] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="link-pl-name" className="block text-xs font-semibold text-[#B3B3B3] mb-1.5">
              Custom Playlist Name (optional)
            </label>
            <input
              id="link-pl-name"
              type="text"
              value={linkPlaylistName}
              onChange={(e) => setLinkPlaylistName(e.target.value)}
              placeholder="Leave blank to use original playlist title"
              className="w-full px-3.5 py-2.5 rounded-md bg-[#121212] border border-white/15 text-sm text-white placeholder-[#666666] focus:border-[#1DB954] focus:outline-none"
            />
          </div>

          {error && <p className="text-xs font-medium text-red-400">{error}</p>}

          {privateLinkDetected && (
            <div className="p-4 rounded-xl bg-[#121212] border border-[#1DB954]/30 space-y-3">
              <div className="flex items-start gap-2.5">
                <Lock size={15} className="text-[#1DB954] shrink-0 mt-0.5" />
                <p className="text-xs text-[#D4D4D4] leading-relaxed">
                  <strong className="text-white">Private playlist helper:</strong> Export your
                  private Spotify or YouTube Music playlist to text/CSV in 10 seconds, then paste
                  or upload it in Tab 2.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <a
                  href="https://www.tunemymusic.com/transfer"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold transition-colors"
                >
                  <ExternalLink size={13} />
                  <span>Open Free Playlist Exporter (TuneMyMusic)</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setTab('paste');
                    setError(null);
                    setPrivateLinkDetected(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <FileSpreadsheet size={13} />
                  <span>Switch to Tab 2 (Smart Paste / CSV)</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4">
            {importing ? (
              <div className="flex items-center gap-3 flex-1">
                <Loader2 size={18} className="animate-spin text-[#1DB954] shrink-0" />
                <div className="flex-1 max-w-xs">
                  {progress.total > 0 && (
                    <div className="h-1.5 bg-white/10 rounded-full overflow-hidden mb-1">
                      <div
                        className="h-full bg-[#1DB954] transition-all duration-200"
                        style={{ width: `${(progress.done / progress.total) * 100}%` }}
                      />
                    </div>
                  )}
                  <p className="text-xs text-[#B3B3B3] font-mono tabular-nums">
                    {progress.label || 'Importing...'}
                  </p>
                </div>
              </div>
            ) : (
              <span className="text-xs text-[#B3B3B3]">
                Supports Spotify public &amp; ?si=/?pt= links, YouTube Music (Piped/Invidious JSON) &amp; JioSaavn
              </span>
            )}

            <button
              type="submit"
              disabled={importing}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#1DB954] hover:bg-[#1ED760] disabled:opacity-50 text-black text-sm font-bold transition-colors cursor-pointer"
            >
              <Download size={16} />
              <span>{importing ? 'Importing...' : 'Import Now'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: Private Playlist Smart Paste / CSV Upload */}
      {tab === 'paste' && (
        <form
          onSubmit={handleSmartPasteImport}
          className="bg-[#181818] border border-white/10 rounded-xl p-5 sm:p-6 space-y-5"
        >
          {/* CSV / TXT File Upload + Starter Packs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#B3B3B3]">Quick samples:</span>
              {STARTER_PACKS.map((pack) => (
                <button
                  key={pack.name}
                  type="button"
                  onClick={() => {
                    setPastePlaylistName(pack.name);
                    setPasteText(pack.lines);
                    setError(null);
                  }}
                  className="px-3 py-1.5 rounded-full bg-[#242424] hover:bg-[#2E2E2E] border border-white/10 text-xs font-medium text-white transition-colors cursor-pointer"
                >
                  {pack.name}
                </button>
              ))}
            </div>

            <div>
              <input
                ref={csvInputRef}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                onChange={(e) => void handleCsvFileUpload(e.target.files?.[0])}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => csvInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <FileSpreadsheet size={14} className="text-[#1DB954]" />
                <span>Upload .CSV / .TXT</span>
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="paste-pl-name" className="block text-xs font-semibold text-[#B3B3B3] mb-1.5">
              Playlist Name
            </label>
            <input
              id="paste-pl-name"
              type="text"
              value={pastePlaylistName}
              onChange={(e) => setPastePlaylistName(e.target.value)}
              placeholder="e.g., My Private Spotify Mix"
              className="w-full px-3.5 py-2.5 rounded-md bg-[#121212] border border-white/15 text-sm text-white placeholder-[#666666] focus:border-[#1DB954] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="paste-tracks" className="block text-xs font-semibold text-[#B3B3B3] mb-1.5">
              Smart Paste from Spotify / YouTube Music (auto-cleans track numbers, timestamps &amp; CSV columns)
            </label>
            <textarea
              id="paste-tracks"
              rows={8}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`Paste raw copied playlist text or lines like:\n1. Sabrina Carpenter - Espresso  2:55\n2. Ed Sheeran - Shape of You  3:53\n3. Karan Aujla - Softly`}
              className="w-full px-3.5 py-3 rounded-md bg-[#121212] border border-white/15 text-sm text-white font-mono placeholder-[#666666] focus:border-[#1DB954] focus:outline-none resize-y"
            />
          </div>

          {error && <p className="text-xs font-medium text-red-400">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-4">
            {importing ? (
              <div className="flex items-center gap-3 flex-1">
                <Loader2 size={18} className="animate-spin text-[#1DB954] shrink-0" />
                <div className="flex-1 max-w-xs">
                  <div className="h-1.5 bg-white/10 rounded-full overflow-hidden mb-1">
                    <div
                      className="h-full bg-[#1DB954] transition-all duration-200"
                      style={{
                        width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
                      }}
                    />
                  </div>
                  <p className="text-xs text-[#B3B3B3] font-mono tabular-nums">{progress.label}</p>
                </div>
              </div>
            ) : (
              <span className="text-xs text-[#B3B3B3]">
                Supports Exportify / TuneMyMusic CSVs &amp; raw copy-paste (up to 60 songs/batch)
              </span>
            )}

            <button
              type="submit"
              disabled={importing}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#1DB954] hover:bg-[#1ED760] disabled:opacity-50 text-black text-sm font-bold transition-colors cursor-pointer"
            >
              <Download size={16} />
              <span>{importing ? 'Matching...' : 'Clean & Import Tracks'}</span>
            </button>
          </div>
        </form>
      )}

      {/* TAB 3: Upload Local MP3 / WAV Files (Personal / Suno AI tracks) */}
      {tab === 'local' && guest && (
        <div className="space-y-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingAudio(true);
            }}
            onDragLeave={() => setDraggingAudio(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDraggingAudio(false);
              void handleLocalAudioFiles(e.dataTransfer.files);
            }}
            onClick={() => audioInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') audioInputRef.current?.click();
            }}
            className={`border-2 border-dashed rounded-xl p-8 sm:p-10 text-center transition-colors cursor-pointer ${
              draggingAudio
                ? 'border-[#1DB954] bg-[#1DB954]/10'
                : 'border-white/15 bg-[#181818] hover:border-white/30 hover:bg-[#1F1F1F]'
            }`}
          >
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
              multiple
              onChange={(e) => void handleLocalAudioFiles(e.target.files)}
              className="hidden"
            />
            <div className="w-12 h-12 rounded-full bg-[#1DB954]/15 text-[#1DB954] flex items-center justify-center mx-auto mb-3">
              {uploadingAudio ? <Loader2 size={24} className="animate-spin" /> : <Upload size={24} />}
            </div>
            <h2 className="text-base font-bold text-white mb-1">
              {uploadingAudio ? 'Adding audio files...' : 'Upload Local MP3 / WAV / Suno AI Tracks'}
            </h2>
            <p className="text-xs text-[#B3B3B3] mb-4">
              Drag &amp; drop files here or click to browse · Saved privately in IndexedDB under{' '}
              <span className="font-mono text-white">{guest.guestId}</span>
            </p>
            <span className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1DB954] text-black text-xs font-bold">
              Select Audio Files
            </span>
          </div>

          {guest.uploadedTracks.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
                  <FileAudio2 size={16} className="text-[#1DB954]" />
                  Uploaded Local Tracks ({guest.uploadedTracks.length})
                </span>
                <button
                  type="button"
                  onClick={() => playTrackList(guest.uploadedTracks, 0)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold cursor-pointer"
                >
                  <Play size={13} fill="currentColor" />
                  <span>Play All</span>
                </button>
              </div>
              <div className="space-y-0.5">
                {guest.uploadedTracks.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    trackList={guest.uploadedTracks}
                    onSelectArtist={onSelectArtist}
                    onRequestAddToPlaylist={onRequestAddToPlaylist}
                    onRemove={() => deleteUploadedTrack(track.id)}
                    removeLabel="Delete local track"
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Import Success Card */}
      {importedResult && (
        <div className="mt-6 bg-[#181818] border border-[#1DB954]/40 rounded-xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <MediaArtwork
              src={importedResult.coverImage}
              alt={importedResult.name}
              variant="playlist"
              className="w-16 h-16 rounded-md"
              iconSize={28}
            />
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1DB954] mb-0.5">
                <CheckCircle2 size={14} />
                <span>Playlist Imported</span>
              </div>
              <h2 className="text-base font-bold text-white truncate">{importedResult.name}</h2>
              <p className="text-xs text-[#B3B3B3] font-mono tabular-nums">
                {importedResult.tracks.length} playable tracks saved
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => playTrackList(importedResult.tracks, 0)}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#1DB954] hover:bg-[#1ED760] text-black text-xs font-bold cursor-pointer"
            >
              <Play size={14} fill="currentColor" />
              <span>Play Now</span>
            </button>
            <button
              type="button"
              onClick={() => onPlaylistCreated(importedResult)}
              className="px-4 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer"
            >
              Open Playlist
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
