interface EdgeSearchTrack {
  videoId: string;
  title: string;
  artist: string;
  duration: number;
  image: string;
}

const NON_MUSIC_NOISE_RE =
  /\b(full\s*movie|full\s*episode|gameplay|walkthrough|trailer|teaser|unboxing|review|news\s*live|podcast|interview|speech|lecture|tutorial|how\s*to)\b/i;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 5000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function parseDurationTextToSec(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  const parts = clean
    .split(':')
    .map((p) => Number.parseInt(p.replace(/[^0-9]/g, ''), 10))
    .filter((n) => Number.isFinite(n));
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function extractBalancedJson(html: string, marker: string): any {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

async function searchMusicTracksServerSide(rawQuery: string, limit = 12): Promise<EdgeSearchTrack[]> {
  const cleanQ = rawQuery.trim();
  if (!cleanQ) return [];

  try {
    const ytRes = await fetchWithTimeout(
      'https://www.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: '2.20240726.00.00',
              hl: 'en',
              gl: 'IN',
            },
          },
          query: cleanQ,
          params: 'EgIQAQ%3D%3D',
        }),
      },
      5500
    );

    if (ytRes.ok) {
      const data: any = await ytRes.json();
      const results: EdgeSearchTrack[] = [];
      const seen = new Set<string>();

      const sections =
        data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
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
          if (durationSec > 0 && (durationSec < 15 || durationSec > 900)) continue;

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
            duration: durationSec || 180,
            image: `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`,
          });

          if (results.length >= limit) return results;
        }
      }
    }
  } catch {}

  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
      cleanQ
    )}&sp=EgIQAQ%253D%253D`;
    const res = await fetchWithTimeout(
      searchUrl,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie:
            'CONSENT=YES+cb.20210328-17-p0.en+FX+678; SOCS=CAISNQgDEitib3FfaWRlbnRpdHlmcm9udGVuZHVpc2VydmVyXzIwMjMwODI5LjA3X3AxGgJlbiACGgYIgJnPpwY',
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
        if (durationSec > 0 && (durationSec < 15 || durationSec > 900)) continue;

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
          duration: durationSec || 180,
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
          duration: 180,
          image: `https://i.ytimg.com/vi/${match[1]}/hqdefault.jpg`,
        });
      }
    }
    return results;
  } catch {
    return [];
  }
}

async function resolveSaavnUrlsServerSide(query: string): Promise<string[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  const endpoints = [
    `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(cleanQ)}&limit=6&page=1`,
    `https://saavn.dev/api/search/songs?query=${encodeURIComponent(cleanQ)}&limit=6&page=1`,
    `https://jiosaavn-api-privatecvc2.vercel.app/search/songs?query=${encodeURIComponent(cleanQ)}&limit=6&page=1`,
  ];

  for (const url of endpoints) {
    try {
      const res = await fetchWithTimeout(url, {}, 4500);
      if (!res.ok) continue;
      const json: any = await res.json();
      const results = Array.isArray(json?.data?.results) ? json.data.results : [];
      for (const song of results) {
        const downloads = Array.isArray(song?.downloadUrl) ? song.downloadUrl : [];
        const urls: string[] = [];
        for (const q of ['320kbps', '160kbps', '96kbps', '48kbps']) {
          const match = downloads.find((d: any) => d?.quality === q && (d.url || d.link));
          const link = String(match?.url || match?.link || '').replace(/^http:\/\//i, 'https://');
          if (link && !urls.includes(link)) urls.push(link);
        }
        if (urls.length > 0) return urls;
      }
    } catch {}
  }

  return [];
}

async function extractDirectInnertubeAudio(videoId: string): Promise<string[]> {
  const clients = [
    {
      clientName: 'ANDROID_VR',
      clientVersion: '1.60.19',
      clientId: '28',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      osName: 'Android',
      osVersion: '12L',
      androidSdkVersion: 32,
      userAgent:
        'com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
    },
    {
      clientName: 'IOS',
      clientVersion: '19.29.1',
      clientId: '5',
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '17.5.1.21F90',
      userAgent:
        'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X)',
    },
    {
      clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
      clientVersion: '2.0',
      clientId: '85',
      deviceMake: '',
      deviceModel: '',
      osName: '',
      osVersion: '',
      userAgent:
        'Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36',
      thirdParty: { embedUrl: 'https://www.youtube.com/' },
    },
  ];

  for (const c of clients) {
    try {
      const clientPayload: Record<string, unknown> = {
        clientName: c.clientName,
        clientVersion: c.clientVersion,
        hl: 'en',
        gl: 'IN',
      };
      if (c.deviceMake) clientPayload.deviceMake = c.deviceMake;
      if (c.deviceModel) clientPayload.deviceModel = c.deviceModel;
      if (c.osName) clientPayload.osName = c.osName;
      if (c.osVersion) clientPayload.osVersion = c.osVersion;
      if (c.androidSdkVersion) clientPayload.androidSdkVersion = c.androidSdkVersion;

      const contextPayload: Record<string, unknown> = {
        client: clientPayload,
      };
      if (c.thirdParty) {
        contextPayload.thirdParty = c.thirdParty;
      }

      const res = await fetchWithTimeout(
        'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': c.userAgent,
            'X-YouTube-Client-Name': c.clientId,
            'X-YouTube-Client-Version': c.clientVersion,
          },
          body: JSON.stringify({
            videoId,
            context: contextPayload,
            playbackContext: {
              contentPlaybackContext: {
                html5Preference: 'HTML5_PREF_WANTS',
              },
            },
            contentCheckOk: true,
            racyCheckOk: true,
          }),
        },
        4500
      );

      if (!res.ok) continue;
      const data: any = await res.json();
      const formats = [
        ...(Array.isArray(data?.streamingData?.adaptiveFormats)
          ? data.streamingData.adaptiveFormats
          : []),
        ...(Array.isArray(data?.streamingData?.formats) ? data.streamingData.formats : []),
      ];

      const audioFormats = formats
        .filter((f: any) => String(f?.mimeType || '').startsWith('audio/') && typeof f?.url === 'string')
        .sort((a: any, b: any) => {
          const aM4a = String(a?.mimeType || '').includes('mp4') ? 1 : 0;
          const bM4a = String(b?.mimeType || '').includes('mp4') ? 1 : 0;
          if (aM4a !== bM4a) return bM4a - aM4a;
          return Number(b?.bitrate || 0) - Number(a?.bitrate || 0);
        });

      const directUrls = audioFormats
        .map((f: any) => String(f.url))
        .filter((u: string) => u.startsWith('https://'));

      if (directUrls.length > 0) {
        return directUrls.slice(0, 3);
      }
    } catch {}
  }

  return [];
}

async function resolveYouTubeAudioServerSide(videoId: string): Promise<string[]> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return [];

  const direct = await extractDirectInnertubeAudio(videoId);
  if (direct.length > 0) return direct;

  const mirrors = [
    `https://pipedapi.kavin.rocks/streams/${videoId}`,
    `https://pipedapi.adminforge.de/streams/${videoId}`,
    `https://api.piped.private.coffee/streams/${videoId}`,
    `https://inv.nadeko.net/api/v1/videos/${videoId}`,
  ];

  for (const endpoint of mirrors) {
    try {
      const res = await fetchWithTimeout(endpoint, {}, 3500);
      if (!res.ok) continue;
      const json: any = await res.json();

      if (Array.isArray(json?.audioStreams)) {
        const urls = json.audioStreams
          .map((s: any) => String(s?.url || '').replace(/^http:\/\//i, 'https://'))
          .filter((u: string) => u.startsWith('https://'));
        if (urls.length > 0) return urls.slice(0, 3);
      }

      if (Array.isArray(json?.adaptiveFormats)) {
        const urls = json.adaptiveFormats
          .filter((f: any) => String(f?.type || '').startsWith('audio/'))
          .map((f: any) => String(f?.url || '').replace(/^http:\/\//i, 'https://'))
          .filter((u: string) => u.startsWith('https://'));
        if (urls.length > 0) return urls.slice(0, 3);
      }
    } catch {}
  }

  return [];
}

export const onRequest: PagesFunction = async (context) => {
  if (context.request.method === 'OPTIONS') {
    return jsonResponse({ ok: true });
  }

  const url = new URL(context.request.url);
  const searchQuery = url.searchParams.get('search');
  const saavnQuery = url.searchParams.get('saavn');
  const videoId = url.searchParams.get('v');
  const proxyUrl = url.searchParams.get('proxy');

  if (proxyUrl && proxyUrl.startsWith('https://')) {
    try {
      const rangeHeader = context.request.headers.get('Range');
      const upstreamHeaders: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      };
      if (rangeHeader) {
        upstreamHeaders['Range'] = rangeHeader;
      }
      const upstream = await fetch(proxyUrl, { headers: upstreamHeaders });
      const resHeaders = new Headers();
      resHeaders.set('Access-Control-Allow-Origin', '*');
      resHeaders.set('Content-Type', upstream.headers.get('Content-Type') || 'audio/mp4');
      const contentLength = upstream.headers.get('Content-Length');
      const contentRange = upstream.headers.get('Content-Range');
      const acceptRanges = upstream.headers.get('Accept-Ranges');
      if (contentLength) resHeaders.set('Content-Length', contentLength);
      if (contentRange) resHeaders.set('Content-Range', contentRange);
      if (acceptRanges) resHeaders.set('Accept-Ranges', acceptRanges);
      return new Response(upstream.body, {
        status: upstream.status,
        headers: resHeaders,
      });
    } catch {
      return jsonResponse({ error: 'Proxy stream failed' }, 502);
    }
  }

  if (searchQuery) {
    const tracks = await searchMusicTracksServerSide(searchQuery, 12);
    return jsonResponse({ tracks });
  }

  if (saavnQuery) {
    const urls = await resolveSaavnUrlsServerSide(saavnQuery);
    return jsonResponse({ urls });
  }

  if (videoId) {
    const urls = await resolveYouTubeAudioServerSide(videoId);
    return jsonResponse({ urls });
  }

  return jsonResponse({ error: 'Missing query parameter' }, 400);
};
