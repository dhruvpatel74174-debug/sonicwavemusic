interface Env {}

const SAAVN_BASES = [
  'https://saavn.dev/api',
  'https://saavn.sumit.co/api',
];

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.r4fo.com',
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
];

async function fetchJsonWithTimeout(url: string, ms = 3500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractAudioUrlsFromSaavnSong(song: any): string[] {
  const list = Array.isArray(song?.downloadUrl) ? song.downloadUrl : [];
  const preferred = ['160kbps', '320kbps', '96kbps', '48kbps'];
  const urls: string[] = [];

  for (const q of preferred) {
    const item = list.find((d: any) => d?.quality === q && (d?.url || d?.link));
    const raw = String(item?.url || item?.link || '').replace(/^http:\/\//i, 'https://');
    if (raw.startsWith('https://') && !urls.includes(raw)) {
      urls.push(raw);
    }
  }
  for (const d of list) {
    const raw = String(d?.url || d?.link || '').replace(/^http:\/\//i, 'https://');
    if (raw.startsWith('https://') && !urls.includes(raw)) {
      urls.push(raw);
    }
  }
  return urls;
}

async function resolveByQuery(query: string): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];

  for (const base of SAAVN_BASES) {
    const data = await fetchJsonWithTimeout(
      `${base}/search/songs?query=${encodeURIComponent(q)}&limit=5`,
      3200
    );
    const results = Array.isArray(data?.data?.results) ? data.data.results : [];
    for (const song of results) {
      const urls = extractAudioUrlsFromSaavnSong(song);
      if (urls.length > 0) return urls;
    }
  }
  return [];
}

async function resolveByVideoId(videoId: string): Promise<string[]> {
  const results = await Promise.all([
    ...PIPED_INSTANCES.map(async (base) => {
      const data = await fetchJsonWithTimeout(`${base}/streams/${videoId}`, 2600);
      const streams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
      return streams
        .filter((s: any) => typeof s?.url === 'string' && s.url.startsWith('https://'))
        .sort((a: any, b: any) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))
        .map((s: any) => String(s.url));
    }),
    ...INVIDIOUS_INSTANCES.map(async (base) => {
      const data = await fetchJsonWithTimeout(`${base}/api/v1/videos/${videoId}`, 2600);
      const formats = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
      return formats
        .filter((f: any) => String(f?.type || '').startsWith('audio/') && typeof f?.url === 'string')
        .sort((a: any, b: any) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0))
        .map((f: any) => String(f.url));
    }),
  ]);

  const urls: string[] = [];
  for (const list of results) {
    for (const u of list) {
      if (u && !urls.includes(u)) urls.push(u);
    }
  }
  return urls;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const query = url.searchParams.get('q') || '';
  const videoId = url.searchParams.get('v') || '';
  const proxyTarget = url.searchParams.get('proxy') || '';

  if (proxyTarget) {
    try {
      const targetUrl = new URL(proxyTarget);
      if (targetUrl.protocol !== 'https:') {
        return new Response('Invalid protocol', { status: 400 });
      }
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
        Referer: 'https://www.jiosaavn.com/',
      };
      const rangeHeader = context.request.headers.get('Range');
      if (rangeHeader) {
        upstreamHeaders['Range'] = rangeHeader;
      }

      const upstream = await fetch(targetUrl.toString(), { headers: upstreamHeaders });
      const respHeaders = new Headers();
      respHeaders.set('Access-Control-Allow-Origin', '*');
      respHeaders.set('Access-Control-Allow-Headers', 'Range');
      respHeaders.set('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
      respHeaders.set('Accept-Ranges', 'bytes');
      respHeaders.set('Content-Type', upstream.headers.get('Content-Type') || 'audio/mp4');
      const contentRange = upstream.headers.get('Content-Range');
      if (contentRange) respHeaders.set('Content-Range', contentRange);
      const contentLength = upstream.headers.get('Content-Length');
      if (contentLength) respHeaders.set('Content-Length', contentLength);

      return new Response(upstream.body, {
        status: upstream.status,
        headers: respHeaders,
      });
    } catch {
      return new Response('Stream proxy error', { status: 502 });
    }
  }

  let rawUrls: string[] = [];
  if (query.trim()) {
    rawUrls = await resolveByQuery(query);
  } else if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    rawUrls = await resolveByVideoId(videoId);
  }

  const origin = url.origin;
  const proxiedUrls = rawUrls.slice(0, 2).map((u) => `${origin}/api/stream?proxy=${encodeURIComponent(u)}`);

  return new Response(
    JSON.stringify({
      urls: [...proxiedUrls, ...rawUrls],
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    }
  );
};
