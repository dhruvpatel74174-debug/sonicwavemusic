interface Env {}

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.tokhmi.xyz',
  'https://pipedapi.moomoo.me',
  'https://api.piped.projectsegfau.lt',
  'https://pipedapi.adminforge.de',
];

const INVIDIOUS_INSTANCES = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yt.artemislena.eu',
  'https://invidious.protokolla.fi',
];

async function fetchJsonWithTimeout(url: string, ms = 4000): Promise<any> {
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

async function resolveDirectAudioFromEdge(videoId: string): Promise<string[]> {
  // Race Piped mirrors from Cloudflare Edge
  const pipedPromises = PIPED_INSTANCES.map(async (base) => {
    const data = await fetchJsonWithTimeout(`${base}/streams/${videoId}`, 3800);
    const streams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
    const sorted = streams
      .filter((s: any) => typeof s?.url === 'string' && s.url.startsWith('http'))
      .sort((a: any, b: any) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
    return sorted.map((s: any) => s.url as string);
  });

  const invPromises = INVIDIOUS_INSTANCES.map(async (base) => {
    const data = await fetchJsonWithTimeout(`${base}/api/v1/videos/${videoId}`, 3800);
    const formats = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
    const audioOnly = formats
      .filter((f: any) => String(f?.type || '').startsWith('audio/') && typeof f?.url === 'string')
      .sort((a: any, b: any) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
    return audioOnly.map((f: any) => f.url as string);
  });

  const allResults = await Promise.all([...pipedPromises, ...invPromises]);
  const urls: string[] = [];
  for (const list of allResults) {
    for (const u of list) {
      if (u && !urls.includes(u)) urls.push(u);
    }
  }
  return urls;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const videoId = url.searchParams.get('v') || '';
  const proxyTarget = url.searchParams.get('proxy') || '';

  // Mode 1: Proxy actual audio bytes with Range support so iOS Safari, Android Chrome & APK play natively in background
  if (proxyTarget) {
    try {
      const targetUrl = new URL(proxyTarget);
      if (targetUrl.protocol !== 'https:') {
        return new Response('Invalid protocol', { status: 400 });
      }
      const upstreamHeaders: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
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

  // Mode 2: Resolve stream URLs for a YouTube videoId
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return new Response(JSON.stringify({ urls: [] }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }

  const rawUrls = await resolveDirectAudioFromEdge(videoId);
  const origin = url.origin;
  // Provide both direct URLs and same-origin proxied URLs (bypasses IP/CORS locks on mobile Chrome & iOS Safari)
  const proxiedUrls = rawUrls.slice(0, 3).map((u) => `${origin}/api/stream?proxy=${encodeURIComponent(u)}`);

  return new Response(
    JSON.stringify({
      urls: [...proxiedUrls, ...rawUrls],
    }),
    {
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=1800',
      },
    }
  );
};
