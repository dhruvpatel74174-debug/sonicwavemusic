interface Env {}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
};

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.r4fo.com',
  'https://pipedapi.leptons.xyz',
  'https://api.piped.private.coffee',
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://iv.ggtyler.dev',
  'https://invidious.privacyredirect.com',
];

const NON_MUSIC_NOISE_RE =
  /\b(official\s*trailer|teaser|trailer|reaction|review|explained|interview|behind\s*the\s*scenes|making\s*of|box\s*office|roast|podcast|gameplay|full\s*movie|scene\s*pack)\b/i;

export interface EdgeSearchTrack {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  image: string;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

// Pure TypeScript DES-ECB decryption for JioSaavn official encrypted_media_url (key: "38346591")
const DES_IP = [
  58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4,
  62, 54, 46, 38, 30, 22, 14, 6, 64, 56, 48, 40, 32, 24, 16, 8,
  57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3,
  61, 53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
];
const DES_FP = [
  40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31,
  38, 6, 46, 14, 54, 22, 62, 30, 37, 5, 45, 13, 53, 21, 61, 29,
  36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
  34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25,
];
const DES_E = [
  32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11,
  12, 13, 12, 13, 14, 15, 16, 17, 16, 17, 18, 19, 20, 21, 20, 21,
  22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1,
];
const DES_P = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10,
  2, 8, 24, 14, 32, 27, 3, 9, 19, 13, 30, 6, 22, 11, 4, 25,
];
const DES_PC1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18,
  10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60, 52, 44, 36,
  63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22,
  14, 6, 61, 53, 45, 37, 29, 21, 13, 5, 28, 20, 12, 4,
];
const DES_PC2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4,
  26, 8, 16, 7, 27, 20, 13, 2, 41, 52, 31, 37, 47, 55, 30, 40,
  51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32,
];
const DES_SHIFTS = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
const DES_SBOX = [
  [
    [14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7],
    [0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12, 11, 9, 5, 3, 8],
    [4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0],
    [15, 12, 8, 2, 4, 9, 1, 7, 5, 11, 3, 14, 10, 0, 6, 13],
  ],
  [
    [15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10],
    [3, 13, 4, 7, 15, 2, 8, 14, 12, 0, 1, 10, 6, 9, 11, 5],
    [0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15],
    [13, 8, 10, 1, 3, 15, 4, 2, 11, 6, 7, 12, 0, 5, 14, 9],
  ],
  [
    [10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8],
    [13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5, 14, 12, 11, 15, 1],
    [13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7],
    [1, 10, 13, 0, 6, 9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12],
  ],
  [
    [7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15],
    [13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2, 12, 1, 10, 14, 9],
    [10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4],
    [3, 15, 0, 6, 10, 1, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14],
  ],
  [
    [2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9],
    [14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15, 10, 3, 9, 8, 6],
    [4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14],
    [11, 8, 12, 7, 1, 14, 2, 13, 6, 15, 0, 9, 10, 4, 5, 3],
  ],
  [
    [12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11],
    [10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13, 14, 0, 11, 3, 8],
    [9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6],
    [4, 3, 2, 12, 9, 5, 15, 10, 11, 14, 1, 7, 6, 0, 8, 13],
  ],
  [
    [4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1],
    [13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5, 12, 2, 15, 8, 6],
    [1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2],
    [6, 11, 13, 8, 1, 4, 10, 7, 9, 5, 0, 15, 14, 2, 3, 12],
  ],
  [
    [13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7],
    [1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6, 11, 0, 14, 9, 2],
    [7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8],
    [2, 1, 14, 7, 4, 10, 8, 13, 15, 12, 9, 0, 3, 5, 6, 11],
  ],
];

function bytesToBits(bytes: Uint8Array): number[] {
  const bits: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    for (let b = 7; b >= 0; b--) {
      bits.push((bytes[i] >> b) & 1);
    }
  }
  return bits;
}

function bitsToBytes(bits: number[]): Uint8Array {
  const out = new Uint8Array(bits.length / 8);
  for (let i = 0; i < out.length; i++) {
    let val = 0;
    for (let b = 0; b < 8; b++) {
      val = (val << 1) | (bits[i * 8 + b] & 1);
    }
    out[i] = val;
  }
  return out;
}

function permute(bits: number[], table: number[]): number[] {
  return table.map((idx) => bits[idx - 1]);
}

function generateDesSubkeys(keyStr: string): number[][] {
  const keyBytes = new TextEncoder().encode(keyStr);
  const keyBits = permute(bytesToBits(keyBytes), DES_PC1);
  let C = keyBits.slice(0, 28);
  let D = keyBits.slice(28, 56);
  const subkeys: number[][] = [];
  for (let r = 0; r < 16; r++) {
    const s = DES_SHIFTS[r];
    C = C.slice(s).concat(C.slice(0, s));
    D = D.slice(s).concat(D.slice(0, s));
    subkeys.push(permute(C.concat(D), DES_PC2));
  }
  return subkeys;
}

function decryptDesEcbBase64(b64: string, keyStr: string): string {
  const binStr = atob(b64.trim());
  const cipher = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) cipher[i] = binStr.charCodeAt(i);
  const subkeys = generateDesSubkeys(keyStr);
  const plainChunks: Uint8Array[] = [];

  for (let offset = 0; offset + 8 <= cipher.length; offset += 8) {
    const blockBits = permute(bytesToBits(cipher.slice(offset, offset + 8)), DES_IP);
    let L = blockBits.slice(0, 32);
    let R = blockBits.slice(32, 64);
    for (let r = 15; r >= 0; r--) {
      const expanded = permute(R, DES_E);
      const xored = expanded.map((bit, i) => bit ^ subkeys[r][i]);
      const sOut: number[] = [];
      for (let s = 0; s < 8; s++) {
        const chunk = xored.slice(s * 6, s * 6 + 6);
        const row = (chunk[0] << 1) | chunk[5];
        const col = (chunk[1] << 3) | (chunk[2] << 2) | (chunk[3] << 1) | chunk[4];
        const val = DES_SBOX[s][row][col];
        sOut.push((val >> 3) & 1, (val >> 2) & 1, (val >> 1) & 1, val & 1);
      }
      const fOut = permute(sOut, DES_P);
      const nextR = L.map((bit, i) => bit ^ fOut[i]);
      L = R;
      R = nextR;
    }
    const preOut = R.concat(L);
    plainChunks.push(bitsToBytes(permute(preOut, DES_FP)));
  }

  const totalLen = plainChunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of plainChunks) {
    merged.set(c, pos);
    pos += c.length;
  }
  const pad = merged[merged.length - 1];
  const unpadded = pad > 0 && pad <= 8 ? merged.slice(0, merged.length - pad) : merged;
  return new TextDecoder().decode(unpadded);
}

function parseDurationTextToSec(text: string): number {
  const parts = text
    .trim()
    .split(':')
    .map((p) => Number.parseInt(p, 10))
    .filter((n) => Number.isFinite(n));
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function extractBalancedJson(source: string, marker: string): any | null {
  const idx = source.indexOf(marker);
  if (idx === -1) return null;
  const start = source.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inStr = false;
  let escape = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inStr) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

async function searchJioSaavnDirectEdge(query: string): Promise<string[]> {
  const urls: string[] = [];
  const cleanQ = query
    .replace(/\(from\s+["'“”]?.*?["'“”]?\)/gi, ' ')
    .replace(/\(feat\..*?\)|\[feat\..*?\]/gi, ' ')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const queries = Array.from(new Set([cleanQ, cleanQ.split(' ').slice(0, 3).join(' ')])).filter(
    (q) => q.length >= 2
  );

  // 1. Official JioSaavn api.php with DES decryption (reliable 320kbps/160kbps AAC URLs)
  for (const q of queries) {
    try {
      const res = await fetchWithTimeout(
        `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(
          q
        )}&p=1&n=5`,
        {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'application/json, text/plain, */*',
            Referer: 'https://www.jiosaavn.com/',
          },
        },
        4500
      );
      if (res.ok) {
        const data: any = await res.json();
        const results = Array.isArray(data?.results) ? data.results : [];
        for (const item of results.slice(0, 2)) {
          const enc = item?.more_info?.encrypted_media_url || item?.encrypted_media_url;
          if (typeof enc === 'string' && enc.length > 10) {
            try {
              const decrypted = decryptDesEcbBase64(enc, '38346591')
                .replace(/^http:\/\//i, 'https://')
                .trim();
              if (decrypted.startsWith('https://')) {
                const u160 = decrypted.replace(/_96\.mp4|_320\.mp4/i, '_160.mp4');
                const u320 = decrypted.replace(/_96\.mp4|_160\.mp4/i, '_320.mp4');
                for (const u of [u160, u320, decrypted]) {
                  if (!urls.includes(u)) urls.push(u);
                }
              }
            } catch {}
          }
        }
        if (urls.length > 0) return urls;
      }
    } catch {}
  }

  // 2. Fallback to public community mirrors
  const bases = ['https://saavn.sumit.co/api', 'https://saavn.dev/api'];
  for (const q of queries) {
    for (const base of bases) {
      try {
        const res = await fetchWithTimeout(
          `${base}/search/songs?query=${encodeURIComponent(q)}&limit=5&page=1`,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
              Accept: 'application/json',
            },
          },
          4000
        );
        if (!res.ok) continue;
        const data: any = await res.json();
        const results = Array.isArray(data?.data?.results) ? data.data.results : [];
        for (const song of results.slice(0, 2)) {
          const downloads = Array.isArray(song?.downloadUrl) ? song.downloadUrl : [];
          for (const qual of ['160kbps', '320kbps', '96kbps']) {
            const hit = downloads.find((d: any) => d?.quality === qual && (d?.url || d?.link));
            const raw = String(hit?.url || hit?.link || '').replace(/^http:\/\//i, 'https://');
            if (raw && raw.startsWith('https://') && !urls.includes(raw)) {
              urls.push(raw);
            }
          }
        }
        if (urls.length > 0) return urls;
      } catch {}
    }
  }

  return urls;
}

async function searchMusicTracksServerSide(rawQuery: string, limit = 12): Promise<EdgeSearchTrack[]> {
  const cleanQ = rawQuery.trim();
  if (!cleanQ) return [];
  const hasMusicHint = /\b(song|audio|music|bgm|theme|ost|phonk|remix|lofi|slowed|reverb|instrumental)\b/i.test(
    cleanQ
  );
  const searchQuery = hasMusicHint ? cleanQ : `${cleanQ} official audio song`;

  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      searchQuery
    )}&sp=EgIQAQ%253D%253D`;
    const res = await fetchWithTimeout(
      searchUrl,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      },
      5500
    );
    if (!res.ok) return [];
    const html = await res.text();
    const initialData = extractBalancedJson(html, 'var ytInitialData =');
    const results: EdgeSearchTrack[] = [];
    const seen = new Set<string>();

    const sections =
      initialData?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
        ?.contents || [];

    for (const sec of sections) {
      const items = sec?.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const vr = item?.videoRenderer;
        if (!vr || !vr.videoId || seen.has(vr.videoId)) continue;
        const title =
          vr?.title?.runs?.map((r: any) => r.text).join('') ||
          vr?.title?.simpleText ||
          '';
        if (!title || NON_MUSIC_NOISE_RE.test(title)) continue;

        const durationText = vr?.lengthText?.simpleText || '';
        const durationSec = parseDurationTextToSec(durationText);
        if (durationSec > 0 && (durationSec < 25 || durationSec > 900)) continue;

        const artistRaw =
          vr?.ownerText?.runs?.[0]?.text ||
          vr?.longBylineText?.runs?.[0]?.text ||
          'YouTube Music';
        const artist = artistRaw.replace(/\s*-\s*Topic$/i, '').trim();

        seen.add(vr.videoId);
        results.push({
          videoId: vr.videoId,
          title: title.trim(),
          artist,
          duration: durationSec || 210,
          image: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`,
        });

        if (results.length >= limit) return results;
      }
    }

    if (results.length === 0) {
      const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
      if (match) {
        results.push({
          videoId: match[1],
          title: cleanQ,
          artist: 'Music Stream',
          duration: 210,
          image: `https://i.ytimg.com/vi/${match[1]}/hqdefault.jpg`,
        });
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function resolveFromCobaltAndMirrors(videoId: string): Promise<string[]> {
  const urls: string[] = [];

  const clients = [
    {
      clientName: 'ANDROID_VR',
      clientVersion: '1.60.19',
      userAgent:
        'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    },
    {
      clientName: 'IOS',
      clientVersion: '19.45.4',
      userAgent:
        'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)',
    },
    {
      clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
      clientVersion: '2.0',
      userAgent:
        'Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit/538.1 (KHTML, like Gecko) Version/6.0 TV Safari/538.1',
      thirdParty: { embedUrl: 'https://www.youtube.com/' },
    },
  ];

  for (const c of clients) {
    try {
      const bodyPayload: any = {
        videoId,
        context: {
          client: {
            clientName: c.clientName,
            clientVersion: c.clientVersion,
            hl: 'en',
            gl: 'IN',
          },
        },
      };
      if (c.thirdParty) {
        bodyPayload.context.thirdParty = c.thirdParty;
      }

      const res = await fetchWithTimeout(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': c.userAgent,
          },
          body: JSON.stringify(bodyPayload),
        },
        4200
      );
      if (!res.ok) continue;
      const data: any = await res.json();
      const formats = Array.isArray(data?.streamingData?.adaptiveFormats)
        ? data.streamingData.adaptiveFormats
        : [];
      const audioFormats = formats
        .filter(
          (f: any) =>
            String(f?.mimeType || '').startsWith('audio/') &&
            typeof f?.url === 'string' &&
            f.url.startsWith('https://')
        )
        .sort((a: any, b: any) => {
          const aMp4 = String(a?.mimeType || '').includes('audio/mp4') ? 1 : 0;
          const bMp4 = String(b?.mimeType || '').includes('audio/mp4') ? 1 : 0;
          if (aMp4 !== bMp4) return bMp4 - aMp4;
          return Number(b?.bitrate || 0) - Number(a?.bitrate || 0);
        });

      if (audioFormats.length > 0) {
        for (const f of audioFormats.slice(0, 2)) {
          const u = String(f.url);
          if (!urls.includes(u)) urls.push(u);
        }
        return urls;
      }
    } catch {}
  }

  const tasks = [
    ...PIPED_INSTANCES.map(async (base): Promise<string[]> => {
      const res = await fetchWithTimeout(`${base}/streams/${videoId}`, {}, 3800);
      if (!res.ok) throw new Error('piped error');
      const data: any = await res.json();
      const streams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
      const hits = streams
        .filter((s: any) => typeof s?.url === 'string' && s.url.startsWith('https://'))
        .sort((a: any, b: any) => Number(b?.bitrate || 0) - Number(a?.bitrate || 0))
        .slice(0, 2)
        .map((s: any) => s.url);
      if (hits.length === 0) throw new Error('no streams');
      return hits;
    }),
    ...INVIDIOUS_INSTANCES.map(async (base): Promise<string[]> => {
      const res = await fetchWithTimeout(`${base}/api/v1/videos/${videoId}`, {}, 3800);
      if (!res.ok) throw new Error('inv error');
      const data: any = await res.json();
      const formats = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
      const hits = formats
        .filter(
          (f: any) =>
            String(f?.type || '').startsWith('audio/') &&
            typeof f?.url === 'string' &&
            f.url.startsWith('https://')
        )
        .sort((a: any, b: any) => Number(b?.bitrate || 0) - Number(a?.bitrate || 0))
        .slice(0, 2)
        .map((f: any) => f.url);
      if (hits.length === 0) throw new Error('no formats');
      return hits;
    }),
  ];

  const settled = await Promise.allSettled(tasks);
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      for (const u of item.value) {
        if (!urls.includes(u)) urls.push(u);
      }
    }
  }
  return urls;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const proxyTarget = url.searchParams.get('proxy');
  const saavnQuery = url.searchParams.get('saavn');
  const searchParam = url.searchParams.get('search');
  const videoIdParam = url.searchParams.get('v');
  const queryParam = url.searchParams.get('q');

  if (proxyTarget) {
    try {
      const parsedTarget = new URL(proxyTarget);
      if (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') {
        return new Response('Invalid protocol', { status: 400, headers: CORS_HEADERS });
      }
      const forwardHeaders = new Headers();
      const rangeHeader = request.headers.get('Range');
      if (rangeHeader) {
        forwardHeaders.set('Range', rangeHeader);
      }

      if (parsedTarget.hostname.includes('googlevideo.com')) {
        const clientParam = parsedTarget.searchParams.get('c') || '';
        if (clientParam === 'IOS') {
          forwardHeaders.set(
            'User-Agent',
            'com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)'
          );
        } else if (clientParam === 'ANDROID_VR') {
          forwardHeaders.set(
            'User-Agent',
            'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip'
          );
        } else {
          forwardHeaders.set(
            'User-Agent',
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
          );
        }
      } else {
        forwardHeaders.set(
          'User-Agent',
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
        );
      }

      forwardHeaders.set('Accept', '*/*');
      if (parsedTarget.hostname.includes('saavncdn') || parsedTarget.hostname.includes('jiosaavn')) {
        forwardHeaders.set('Referer', 'https://www.jiosaavn.com/');
        forwardHeaders.set('Origin', 'https://www.jiosaavn.com');
      }

      const upstream = await fetch(parsedTarget.toString(), {
        method: request.method,
        headers: forwardHeaders,
        redirect: 'follow',
      });

      const respHeaders = new Headers(CORS_HEADERS);
      const copyHeaders = ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges'];
      for (const h of copyHeaders) {
        const val = upstream.headers.get(h);
        if (val) respHeaders.set(h, val);
      }
      if (!respHeaders.has('Content-Type') || respHeaders.get('Content-Type') === 'application/octet-stream') {
        respHeaders.set('Content-Type', 'audio/mp4');
      }
      if (!respHeaders.has('Accept-Ranges')) {
        respHeaders.set('Accept-Ranges', 'bytes');
      }

      return new Response(upstream.body, {
        status: upstream.status,
        headers: respHeaders,
      });
    } catch {
      return new Response('Stream proxy error', { status: 502, headers: CORS_HEADERS });
    }
  }

  if (saavnQuery && saavnQuery.trim().length > 1) {
    const urls = await searchJioSaavnDirectEdge(saavnQuery.trim());
    return new Response(JSON.stringify({ urls }), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=1800',
      },
    });
  }

  if (searchParam && searchParam.trim().length > 1) {
    const tracks = await searchMusicTracksServerSide(searchParam.trim(), 12);
    return new Response(JSON.stringify({ tracks }), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=600',
      },
    });
  }

  let resolvedVideoId =
    videoIdParam && /^[a-zA-Z0-9_-]{11}$/.test(videoIdParam) ? videoIdParam : null;

  if (!resolvedVideoId && queryParam && queryParam.trim().length > 1) {
    const hits = await searchMusicTracksServerSide(queryParam.trim(), 1);
    resolvedVideoId = hits[0]?.videoId || null;
  }

  if (!resolvedVideoId) {
    return new Response(JSON.stringify({ urls: [], videoId: null }), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const audioUrls = await resolveCobaltAndMirrors(resolvedVideoId);

  return new Response(
    JSON.stringify({
      videoId: resolvedVideoId,
      urls: audioUrls,
    }),
    {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=1800',
      },
    }
  );
};
