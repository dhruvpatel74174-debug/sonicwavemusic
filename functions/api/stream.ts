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
  const bases = ['https://saavn.sumit.co/api', 'https://saavn.dev/api'];
  const cleanQ = query
    .replace(/\(from\s+["'“”]?.*?["'“”]?\)/gi, ' ')
    .replace(/\(feat\..*?\)|\[feat\..*?\]/gi, ' ')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const queries = Array.from(new Set([cleanQ, cleanQ.split(' ').slice(0, 3).join(' ')])).filter(
    (q) => q.length >= 2
  );

  for (const q of queries) {
    for (const base of bases) {
      try {
        const res = await fetchWithTimeout(
          `${base}/search/songs?query=${encodeURIComponent(q)}&limit=6&page=1`,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
              Accept: 'application/json',
            },
          },
          4500
        );
        if (!res.ok) continue;
        const data: any = await res.json();
        const results = Array.isArray(data?.data?.results) ? data.data.results : [];
        for (const song of results.slice(0, 3)) {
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

  // 1. Try Cobalt public API instances for direct progressive MP3/M4A stream
  const cobaltInstances = ['https://api.cobalt.tools', 'https://cobalt-api.kwiatekmiki.com'];
  for (const base of cobaltInstances) {
    try {
      const res = await fetchWithTimeout(
        `${base}/`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            url: `https://www.youtube.com/watch?v=${videoId}`,
            downloadMode: 'audio',
            audioFormat: 'mp3',
            audioBitrate: '128',
          }),
        },
        4500
      );
      if (res.ok) {
        const data: any = await res.json();
        if (typeof data?.url === 'string' && data.url.startsWith('http')) {
          urls.push(data.url);
          return urls;
        }
      }
    } catch {}
  }

  // 2. Try YouTube InnerTube clients (ANDROID_VR, IOS, TVHTML5)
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

  // 3. Piped & Invidious mirrors fallback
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
