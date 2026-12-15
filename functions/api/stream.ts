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
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
];

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

async function searchYouTubeVideoIdServerSide(query: string): Promise<string | null> {
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      `${query} official audio`
    )}&sp=EgIQAQ%253D%253D`;
    const res = await fetchWithTimeout(
      searchUrl,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      },
      4500
    );
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

async function resolveAudioFromMirrors(videoId: string): Promise<string[]> {
  const tasks = [
    ...PIPED_INSTANCES.map(async (base): Promise<string[]> => {
      const res = await fetchWithTimeout(`${base}/streams/${videoId}`, {}, 3500);
      if (!res.ok) throw new Error('piped error');
      const data: any = await res.json();
      const streams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
      const urls = streams
        .filter((s: any) => typeof s?.url === 'string' && s.url.startsWith('https://'))
        .sort((a: any, b: any) => Number(b?.bitrate || 0) - Number(a?.bitrate || 0))
        .slice(0, 2)
        .map((s: any) => s.url);
      if (urls.length === 0) throw new Error('no streams');
      return urls;
    }),
    ...INVIDIOUS_INSTANCES.map(async (base): Promise<string[]> => {
      const res = await fetchWithTimeout(`${base}/api/v1/videos/${videoId}`, {}, 3500);
      if (!res.ok) throw new Error('inv error');
      const data: any = await res.json();
      const formats = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
      const urls = formats
        .filter(
          (f: any) =>
            String(f?.type || '').startsWith('audio/') &&
            typeof f?.url === 'string' &&
            f.url.startsWith('https://')
        )
        .sort((a: any, b: any) => Number(b?.bitrate || 0) - Number(a?.bitrate || 0))
        .slice(0, 2)
        .map((f: any) => f.url);
      if (urls.length === 0) throw new Error('no formats');
      return urls;
    }),
  ];

  const settled = await Promise.allSettled(tasks);
  const out: string[] = [];
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      for (const u of item.value) {
        if (!out.includes(u)) out.push(u);
      }
    }
  }
  return out;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const proxyTarget = url.searchParams.get('proxy');
  const videoIdParam = url.searchParams.get('v');
  const queryParam = url.searchParams.get('q');

  // 1. Proxy mode for direct audio streams (with JioSaavn Referer & Range support for Chrome/iOS Safari)
  if (proxyTarget) {
    try {
      const parsedTarget = new URL(proxyTarget);
      if (parsedTarget.protocol !== 'https:' && parsedTarget.protocol !== 'http:') {
        return new Response('Invalid protocol', { status: 400, headers: CORS_HEADERS });
      }
      const forwardHeaders = new Headers();
      const rangeHeader = request.headers.get('Range');
      if (rangeHeader) forwardHeaders.set('Range', rangeHeader);
      forwardHeaders.set(
        'User-Agent',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
      );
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

  // 2. Resolve by videoId or search query
  let resolvedVideoId =
    videoIdParam && /^[a-zA-Z0-9_-]{11}$/.test(videoIdParam) ? videoIdParam : null;

  if (!resolvedVideoId && queryParam && queryParam.trim().length > 1) {
    resolvedVideoId = await searchYouTubeVideoIdServerSide(queryParam.trim());
  }

  if (!resolvedVideoId) {
    return new Response(JSON.stringify({ urls: [], videoId: null }), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const audioUrls = await resolveAudioFromMirrors(resolvedVideoId);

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
