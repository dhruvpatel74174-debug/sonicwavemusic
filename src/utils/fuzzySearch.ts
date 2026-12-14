import { AlbumSummary, ArtistLanguageFilter, Track } from '../types/music';
import { sanitizeText } from './security';

/**
 * Curated high-frequency phonetic/transliteration corrections for Indian & Global
 * artists and tracks where common spellings differ from official catalog metadata.
 */
const PHONETIC_QUERY_CORRECTIONS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /\boperation\s+mole\b/gi, replacement: 'Operation Mole' },
  { pattern: /\boperation\s+moli\b/gi, replacement: 'Operation Mole' },
  { pattern: /\bsai\s+abhyankar\b/gi, replacement: 'Sai Abhyankkar' },
  { pattern: /\bsai\s+abyankar\b/gi, replacement: 'Sai Abhyankkar' },
  { pattern: /\bsai\s+abhyankr\b/gi, replacement: 'Sai Abhyankkar' },
  { pattern: /\basa\s+kuda\b/gi, replacement: 'Aasa Kooda' },
  { pattern: /\baasa\s+kuda\b/gi, replacement: 'Aasa Kooda' },
  { pattern: /\bkachi\s+sera\b/gi, replacement: 'Katchi Sera' },
  { pattern: /\bkatchi\s+sara\b/gi, replacement: 'Katchi Sera' },
  { pattern: /\bsithira\s+puthri\b/gi, replacement: 'Sithira Puthiri' },
  { pattern: /\bhanuman\s+chaleesa\b/gi, replacement: 'Hanuman Chalisa' },
  { pattern: /\bhanuman\s+chalsa\b/gi, replacement: 'Hanuman Chalisa' },
  { pattern: /\barjit\s+singh\b/gi, replacement: 'Arijit Singh' },
  { pattern: /\barijeet\s+singh\b/gi, replacement: 'Arijit Singh' },
  { pattern: /\bshreya\s+ghosal\b/gi, replacement: 'Shreya Ghoshal' },
  { pattern: /\bdiljeet\b/gi, replacement: 'Diljit' },
  { pattern: /\bkaran\s+ojla\b/gi, replacement: 'Karan Aujla' },
  { pattern: /\bsidhu\s+moosewala\b/gi, replacement: 'Sidhu Moose Wala' },
  { pattern: /\banirud\b/gi, replacement: 'Anirudh' },
  { pattern: /\bpritham\b/gi, replacement: 'Pritam' },
  { pattern: /\bkesaria\b/gi, replacement: 'Kesariya' },
  { pattern: /\bap\s+dillon\b/gi, replacement: 'AP Dhillon' },
  { pattern: /\bweeknd\b/gi, replacement: 'The Weeknd' },
  { pattern: /\bweekend\b/gi, replacement: 'The Weeknd' },
  { pattern: /\bsabrina\s+carpentar\b/gi, replacement: 'Sabrina Carpenter' },
  { pattern: /\bbillie\s+eilish\b/gi, replacement: 'Billie Eilish' },
  { pattern: /\bbilly\s+eilish\b/gi, replacement: 'Billie Eilish' },
  { pattern: /\btaylor\s+swfit\b/gi, replacement: 'Taylor Swift' },
];

/**
 * Strips accents, punctuation, and extra whitespace for normalized search comparison.
 */
export function normalizeBasicText(raw: string): string {
  return sanitizeText(raw, 220)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\(feat\..*?\)|\[feat\..*?\]|\(ft\..*?\)|\[ft\..*?\]/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converts Indian (Hindi/Tamil/Telugu/Punjabi/Malayalam/Kannada/Gujarati) & English
 * words into a phonetic equivalence key so spelling differences collapse together:
 * - "Sai Abhyankar" === "Sai Abhyankkar" -> "sai abyankar"
 * - "Operation Mole" & "Operation Mole" -> very close phonetic keys
 * - "Hanuman Chaleesa" === "Hanuman Chalisa" -> "hanuman calisa"
 * - "Kachi Sera" === "Katchi Sera" -> "kaci sera"
 */
export function toPhoneticKey(raw: string): string {
  const base = normalizeBasicText(raw);
  if (!base) return '';

  return base
    .split(' ')
    .map((word) => {
      let w = word;
      // Common Indic & English digraph normalizations
      w = w
        .replace(/ph/g, 'f')
        .replace(/tch/g, 'ch')
        .replace(/ck/g, 'k')
        .replace(/qu/g, 'k')
        .replace(/q/g, 'k')
        .replace(/sh/g, 's')
        .replace(/ch/g, 'c')
        .replace(/bh/g, 'b')
        .replace(/dh/g, 'd')
        .replace(/gh/g, 'g')
        .replace(/jh/g, 'j')
        .replace(/kh/g, 'k')
        .replace(/th/g, 't')
        .replace(/wh/g, 'w')
        .replace(/w/g, 'v')
        .replace(/z/g, 'j')
        .replace(/c(?=[aou])/g, 'k')
        .replace(/ee/g, 'i')
        .replace(/oo/g, 'u')
        .replace(/aa/g, 'a')
        .replace(/ii/g, 'i')
        .replace(/uu/g, 'u')
        .replace(/ae|ai|ei/g, 'e')
        .replace(/au|ou|ow/g, 'o')
        .replace(/y/g, 'i')
        // Collapse repeated adjacent letters ("abhyankkar" -> "abyankar")
        .replace(/(.)\1+/g, '$1');

      // Normalize trailing soft vowel (mole -> moli / mooli)
      if (w.length >= 4 && w.endsWith('e')) {
        w = `${w.slice(0, -1)}i`;
      }
      return w;
    })
    .join(' ')
    .trim();
}

/**
 * Consonant-weighted phonetic skeleton that ignores vowel swaps entirely
 * (e.g. "Operation Mole" -> "prtn ml", "Operation Mole" -> "prtn ml").
 */
export function toConsonantSkeleton(raw: string): string {
  const key = toPhoneticKey(raw);
  if (!key) return '';
  return key
    .split(' ')
    .map((word) => {
      if (word.length <= 2) return word;
      const first = word[0];
      const rest = word.slice(1).replace(/[aeiou]/g, '');
      return `${first}${rest}`.replace(/(.)\1+/g, '$1');
    })
    .join(' ')
    .trim();
}

export function editDistance(a: string, b: string): number {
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

export interface SmartQueryPlan {
  original: string;
  primary: string;
  variants: string[];
  correctedDisplay?: string;
}

/**
 * Produces a smart search query plan with phonetic/typo correction + alternate
 * spelling variants so misspelled or phonetically spelled queries still pull
 * the exact official track across JioSaavn, YouTube Music, and iTunes.
 */
export function buildSmartQueryPlan(rawQuery: string): SmartQueryPlan {
  const original = sanitizeText(rawQuery, 140);
  if (!original) {
    return { original: '', primary: '', variants: [] };
  }

  let corrected = original;
  for (const rule of PHONETIC_QUERY_CORRECTIONS) {
    if (rule.pattern.test(corrected)) {
      rule.pattern.lastIndex = 0;
      corrected = corrected.replace(rule.pattern, rule.replacement);
    }
  }
  corrected = corrected.replace(/\s+/g, ' ').trim();

  const variants: string[] = [];
  const seen = new Set<string>();
  const pushVariant = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      variants.push(trimmed);
    }
  };

  const didCorrect = corrected.toLowerCase() !== original.toLowerCase();
  if (didCorrect) {
    pushVariant(corrected);
    pushVariant(original);
  } else {
    pushVariant(original);
  }

  // Algorithmic double-consonant collapse/expand variant (e.g. "abhyankar" <-> "abhyankkar")
  const collapsedDoubles = corrected.replace(/([bcdfghjklmnpqrstvwxz])\1+/gi, '$1');
  if (collapsedDoubles.toLowerCase() !== corrected.toLowerCase()) {
    pushVariant(collapsedDoubles);
  }

  // Algorithmic Indic vowel variation ("mole" -> "mooli", "chaleesa" -> "chalisa")
  const vowelAlt = corrected
    .replace(/ee/gi, 'i')
    .replace(/oo/gi, 'u')
    .replace(/\b([a-z]{1,4})o([bcdfghjklmnpqrstvwxz])e\b/gi, '$1oo$2i');
  if (vowelAlt.toLowerCase() !== corrected.toLowerCase()) {
    pushVariant(vowelAlt);
  }

  return {
    original,
    primary: variants[0] || original,
    variants: variants.slice(0, 3),
    correctedDisplay: didCorrect ? corrected : undefined,
  };
}

/**
 * Computes a 0..1 phonetic + fuzzy similarity score between a user's query
 * and a candidate title or artist name.
 */
export function computeFuzzyMatchScore(queryRaw: string, candidateRaw: string): number {
  const qNorm = normalizeBasicText(queryRaw);
  const cNorm = normalizeBasicText(candidateRaw);
  if (!qNorm || !cNorm) return 0;

  if (cNorm === qNorm) return 1.0;
  if (cNorm.startsWith(qNorm)) return 0.94;
  if (` ${cNorm} `.includes(` ${qNorm} `)) return 0.88;

  const qPhon = toPhoneticKey(qNorm);
  const cPhon = toPhoneticKey(cNorm);
  if (qPhon && cPhon) {
    if (cPhon === qPhon) return 0.96;
    if (cPhon.startsWith(qPhon)) return 0.9;
    if (` ${cPhon} `.includes(` ${qPhon} `)) return 0.84;
  }

  const qSkel = toConsonantSkeleton(qNorm);
  const cSkel = toConsonantSkeleton(cNorm);
  if (qSkel.length >= 4 && cSkel) {
    if (cSkel === qSkel) return 0.91;
    if (` ${cSkel} `.includes(` ${qSkel} `)) return 0.82;
  }

  // Token-level fuzzy matching (handles 1-2 character typos per word)
  const qTokens = qNorm.split(' ').filter((t) => t.length >= 2);
  const cTokens = cNorm.split(' ').filter((t) => t.length >= 2);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;

  let matchedSum = 0;
  for (const qt of qTokens) {
    const qtPhon = toPhoneticKey(qt);
    const qtSkel = toConsonantSkeleton(qt);
    let bestTokenScore = 0;

    for (const ct of cTokens) {
      if (ct === qt) {
        bestTokenScore = 1;
        break;
      }
      if (ct.startsWith(qt) && qt.length >= 3) {
        bestTokenScore = Math.max(bestTokenScore, 0.9);
        continue;
      }
      const ctPhon = toPhoneticKey(ct);
      if (qtPhon && ctPhon && qtPhon === ctPhon) {
        bestTokenScore = Math.max(bestTokenScore, 0.95);
        continue;
      }
      const ctSkel = toConsonantSkeleton(ct);
      if (qtSkel.length >= 3 && ctSkel === qtSkel) {
        bestTokenScore = Math.max(bestTokenScore, 0.88);
        continue;
      }
      const maxLen = Math.max(qt.length, ct.length);
      if (maxLen >= 4) {
        const dist = editDistance(qtPhon || qt, ctPhon || ct);
        const maxAllowed = maxLen >= 7 ? 2 : 1;
        if (dist <= maxAllowed) {
          bestTokenScore = Math.max(bestTokenScore, 1 - dist / maxLen);
        }
      }
    }
    matchedSum += bestTokenScore;
  }

  return matchedSum / qTokens.length;
}

const CANONICAL_LANGUAGES: Array<{ label: Exclude<ArtistLanguageFilter, 'All'>; patterns: RegExp }> = [
  { label: 'Hindi', patterns: /\b(hindi|bollywood|hindustani)\b/i },
  { label: 'Tamil', patterns: /\b(tamil|kollywood)\b/i },
  { label: 'Telugu', patterns: /\b(telugu|tollywood)\b/i },
  { label: 'Punjabi', patterns: /\b(punjabi|bhangra)\b/i },
  { label: 'Malayalam', patterns: /\b(malayalam|mollywood)\b/i },
  { label: 'Kannada', patterns: /\b(kannada|sandalwood)\b/i },
  { label: 'English', patterns: /\b(english|pop|hip[- ]?hop|r&b|rock|electronic|dance|rap|alternative|indie pop|singer\/songwriter)\b/i },
];

/**
 * Infers a clean canonical language label for a track or album so Artist pages
 * can group and filter discographies by language reliably.
 */
export function inferCanonicalLanguage(
  rawLang?: string,
  title?: string,
  album?: string,
  fallbackDominant?: string
): Exclude<ArtistLanguageFilter, 'All'> | 'Other' {
  const candidates = [rawLang || '', `${title || ''} ${album || ''}`, fallbackDominant || ''];
  for (const text of candidates) {
    if (!text) continue;
    for (const entry of CANONICAL_LANGUAGES) {
      if (entry.patterns.test(text)) {
        return entry.label;
      }
    }
  }
  return 'Other';
}

export function trackMatchesArtistLanguage(
  track: Track,
  filter: ArtistLanguageFilter,
  fallbackDominant?: string
): boolean {
  if (filter === 'All') return true;
  return (
    inferCanonicalLanguage(track.language, track.title, track.album, fallbackDominant) === filter
  );
}

export function albumMatchesArtistLanguage(
  album: AlbumSummary,
  filter: ArtistLanguageFilter,
  fallbackDominant?: string
): boolean {
  if (filter === 'All') return true;
  return inferCanonicalLanguage(album.language, album.name, album.artistText, fallbackDominant) === filter;
}

export interface SearchLanguageIntent {
  language?: Exclude<ArtistLanguageFilter, 'All'>;
  coreQuery: string;
  hasExplicitModifier: boolean;
}

const LANGUAGE_MODIFIER_PATTERNS: Array<{
  label: Exclude<ArtistLanguageFilter, 'All'>;
  regex: RegExp;
}> = [
  { label: 'Hindi', regex: /\b(hindi|bollywood)\b/i },
  { label: 'Telugu', regex: /\b(telugu|tollywood)\b/i },
  { label: 'Tamil', regex: /\b(tamil|kollywood)\b/i },
  { label: 'Malayalam', regex: /\b(malayalam|mollywood)\b/i },
  { label: 'Kannada', regex: /\b(kannada|sandalwood)\b/i },
  { label: 'Punjabi', regex: /\b(punjabi)\b/i },
  { label: 'English', regex: /\b(english)\b/i },
];

/**
 * Detects explicit language modifiers in user search queries
 * (e.g., "Hukum Hindi", "Pushpa Hindi", "Kesariya Telugu", "Anirudh Hindi")
 * and separates the core title/artist query from the target language.
 */
export function detectSearchLanguageIntent(rawQuery: string): SearchLanguageIntent {
  const cleaned = sanitizeText(rawQuery, 140);
  if (!cleaned) {
    return { coreQuery: '', hasExplicitModifier: false };
  }

  for (const entry of LANGUAGE_MODIFIER_PATTERNS) {
    if (entry.regex.test(cleaned)) {
      const stripped = cleaned
        .replace(entry.regex, ' ')
        .replace(/\b(version|ver|song|songs|dubbed|dub|movie|ost|audio)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (stripped.length >= 2) {
        return {
          language: entry.label,
          coreQuery: stripped,
          hasExplicitModifier: true,
        };
      }
      // Query is just the language itself (e.g. "Hindi" or "Tamil songs")
      return {
        language: entry.label,
        coreQuery: cleaned,
        hasExplicitModifier: false,
      };
    }
  }

  return {
    coreQuery: cleaned,
    hasExplicitModifier: false,
  };
}

const TOKEN_STOPWORDS = new Set([
  'from',
  'the',
  'official',
  'audio',
  'video',
  'song',
  'full',
  'lyrical',
  'lyric',
  'lyrics',
  'music',
  'hd',
  '4k',
  'hq',
  'feat',
  'ft',
  'version',
  'ost',
  'movie',
  'theme',
  'soundtrack',
  'original',
  'motion',
  'picture',
]);

function extractCoreTitleTokens(raw: string): string[] {
  const stripped = sanitizeText(raw, 260)
    .replace(/\(from\s+["'“”]?.*?["'“”]?\)/gi, ' ')
    .replace(/\[from\s+["'“”]?.*?["'“”]?\]/gi, ' ')
    .replace(/\((?:official|lyrical|lyric|full|audio|video|hd|4k|hq|feat\.?|ft\.?).*?\)/gi, ' ')
    .replace(/\[(?:official|lyrical|lyric|full|audio|video|hd|4k|hq|feat\.?|ft\.?).*?\]/gi, ' ')
    .replace(/\b(official\s*(music\s*)?(video|audio|lyric\s*video|visualizer)|lyrical\s*(video)?|lyric\s*video|full\s*(video|audio|song)|jukebox)\b/gi, ' ');

  const norm = normalizeBasicText(stripped);
  const tokens = norm
    .split(' ')
    .filter((w) => w.length >= 2 && !TOKEN_STOPWORDS.has(w));
  return tokens.length > 0 ? tokens : norm.split(' ').filter(Boolean);
}

/**
 * Smart Keyword Token Matching for resolving YouTube Music / Piped / Invidious streams:
 * - Strips movie/lyrical/official bracket tags like `(From "Movie") | Official Audio | Lyrical`
 * - Computes core title token coverage (>= 0.70 required) with phonetic + 1-edit tolerance
 * - Verifies artist surname/alias/phonetic match across uploader OR title
 */
export function computeSmartKeywordTokenMatch(
  targetTitle: string,
  targetArtists: string[],
  candidateTitle: string,
  candidateArtist: string
): {
  titleCoverage: number;
  artistMatched: boolean;
  overallScore: number;
} {
  const targetTokens = extractCoreTitleTokens(targetTitle);
  const candTitleTokens = extractCoreTitleTokens(candidateTitle);
  const candFullTokens = extractCoreTitleTokens(`${candidateTitle} ${candidateArtist}`);

  if (targetTokens.length === 0 || candTitleTokens.length === 0) {
    return { titleCoverage: 0, artistMatched: false, overallScore: 0 };
  }

  let matchedCount = 0;
  for (const tTok of targetTokens) {
    const tPhon = toPhoneticKey(tTok);
    const tSkel = toConsonantSkeleton(tTok);

    const found = candTitleTokens.some((cTok) => {
      if (cTok === tTok) return true;
      if (tTok.length >= 4 && (cTok.startsWith(tTok) || tTok.startsWith(cTok))) return true;
      const cPhon = toPhoneticKey(cTok);
      if (tPhon && cPhon && tPhon === cPhon) return true;
      const cSkel = toConsonantSkeleton(cTok);
      if (tSkel.length >= 3 && cSkel && cSkel === tSkel) return true;
      const maxLen = Math.max(tTok.length, cTok.length);
      if (maxLen >= 4) {
        const dist = editDistance(tPhon || tTok, cPhon || cTok);
        if (dist <= (maxLen >= 7 ? 2 : 1)) return true;
      }
      return false;
    });

    if (found) matchedCount += 1;
  }

  const titleCoverage = matchedCount / targetTokens.length;

  // Artist surname / alias / phonetic match against uploader + full candidate title
  const meaningfulArtists = targetArtists
    .map((a) => normalizeBasicText(a))
    .filter(
      (a) =>
        Boolean(a) &&
        !['youtube music', 'unknown artist', 'various artists', 'local upload'].includes(a)
    );

  let artistMatched = meaningfulArtists.length === 0;
  if (!artistMatched) {
    const candCombinedNorm = normalizeBasicText(`${candidateArtist} ${candidateTitle}`);
    const candCombinedPhon = toPhoneticKey(candCombinedNorm);

    for (const artist of meaningfulArtists) {
      const aPhon = toPhoneticKey(artist);
      if (
        candCombinedNorm.includes(artist) ||
        (aPhon.length >= 4 && candCombinedPhon.includes(aPhon))
      ) {
        artistMatched = true;
        break;
      }

      // Match distinctive surname or first/last artist tokens (e.g. "Abhyankkar", "Ravichander", "Arijit")
      const aTokens = artist.split(' ').filter((w) => w.length >= 3);
      if (aTokens.length === 0) continue;

      let artistTokHits = 0;
      let distinctiveSurnameHit = false;
      for (const aTok of aTokens) {
        const aTokPhon = toPhoneticKey(aTok);
        const hit = candFullTokens.some((cTok) => {
          if (cTok === aTok) return true;
          const cPhon = toPhoneticKey(cTok);
          if (aTokPhon && cPhon && aTokPhon === cPhon) return true;
          if (aTok.length >= 5 && cTok.length >= 5 && editDistance(aTokPhon || aTok, cPhon || cTok) <= 1) {
            return true;
          }
          return false;
        });
        if (hit) {
          artistTokHits += 1;
          if (aTok.length >= 5) distinctiveSurnameHit = true;
        }
      }

      if (distinctiveSurnameHit || artistTokHits / aTokens.length >= 0.5) {
        artistMatched = true;
        break;
      }
    }
  }

  const overallScore = titleCoverage * 100 + (artistMatched ? 40 : 0);
  return { titleCoverage, artistMatched, overallScore };
}

