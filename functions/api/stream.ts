async function searchMusicTracksServerSide(rawQuery: string, limit = 12): Promise<EdgeSearchTrack[]> {
  const cleanQ = rawQuery.trim();
  if (!cleanQ) return [];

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
          duration: durationSec || 90,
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
          duration: 90,
          image: `https://i.ytimg.com/vi/${match[1]}/hqdefault.jpg`,
        });
      }
    }
    return results;
  } catch {
    return [];
  }
}
