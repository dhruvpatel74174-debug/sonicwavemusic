interface Env {}

const SAAVN_BASES = [
  'https://saavn.dev/api',
  'https://saavn.sumit.co/api',
];

async function fetchJsonWithTimeout(url: string, ms = 4500): Promise<any> {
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

async function resolveSaavnAudioByQuery(query: string): Promise<string[]> {
  const q = query.trim();
  if (!q) return [];

  for (const base of SAAVN_BASES) {
    const data = await fetchJsonWithTimeout(
      `${base}/search/songs?query=${encodeURIComponent(q)}&limit=5`,
      4000
    );
    const results = Array.isArray(data?.data?.results) ? data.data.results : [];
    for (const song of results) {
      const urls = extractAudioUrlsFromSaavnSong(song);
      if (urls.length > 0) {
        return urls;
      }
    }
  }
  return [];
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const query = url.searchParams.get('q') || '';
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

  if (!query.trim()) {
    return new Response(JSON.stringify({ urls: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }

  const rawUrls = await resolveSaavnAudioByQuery(query);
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
