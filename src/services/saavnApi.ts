export async function resolvePlayableStream(
  track: Track,
  quality: AudioQuality = 'high'
): Promise<ResolvedStreamResult> {
  if (!securityMonitor.recordApiRequest('resolvePlayableStream')) {
    return {
      playbackMode: 'audio',
      url: '',
      fallbackUrls: [],
      qualityLabel: 'HQ Stream',
      unavailableReason: 'Playback paused by Security Shield rate limiter',
    };
  }
  const preferHigh = quality !== 'saver';

  if (track.isLocal && (track.audioUrlHigh || track.audioUrl || track.audioUrlSaver)) {
    const rawUrl = preferHigh
      ? track.audioUrlHigh || track.audioUrl || track.audioUrlSaver || ''
      : track.audioUrlSaver || track.audioUrl || track.audioUrlHigh || '';
    const safeUrl = upgradeToHttpsUrl(rawUrl, true);
    if (safeUrl) {
      return {
        playbackMode: 'audio',
        url: safeUrl,
        fallbackUrls: [],
        youtubeVideoId: track.videoId,
        qualityLabel: track.qualityLabel || '320kbps',
        audioUrlHigh: safeUrl,
        audioUrlSaver: safeUrl,
      };
    }
  }

  const directCandidate = preferHigh
    ? track.audioUrlHigh || track.audioUrl || track.audioUrlSaver || ''
    : track.audioUrlSaver || track.audioUrl || track.audioUrlHigh || '';
  const safeDirect = upgradeToHttpsUrl(directCandidate, true);
  if (safeDirect && !isShortPreviewUrl(safeDirect)) {
    const fallbacks = (track.fallbackAudioUrls || [])
      .map((u) => upgradeToHttpsUrl(u, true))
      .filter((u): u is string => Boolean(u) && u !== safeDirect);
    return {
      playbackMode: 'audio',
      url: safeDirect,
      fallbackUrls: fallbacks,
      youtubeVideoId: track.videoId,
      qualityLabel: track.qualityLabel || '320kbps',
      audioUrlHigh: upgradeToHttpsUrl(track.audioUrlHigh || safeDirect, true),
      audioUrlSaver: upgradeToHttpsUrl(track.audioUrlSaver || safeDirect, true),
    };
  }

  const cached = resolvedAudioCache.get(track.id);
  if (cached?.audioUrlHigh) {
    return {
      playbackMode: 'audio',
      url: cached.audioUrlHigh,
      fallbackUrls: cached.fallbackUrls,
      youtubeVideoId: cached.youtubeVideoId,
      fallbackVideoIds: cached.fallbackVideoIds,
      qualityLabel: cached.qualityLabel,
      audioUrlHigh: cached.audioUrlHigh,
      audioUrlSaver: cached.audioUrlSaver,
    };
  }

  const searchTitle = cleanOfficialTitle(track.title) || track.title;
  const artistName =
    track.artists[0]?.name && !PLACEHOLDER_ARTIST_NAMES.has(track.artists[0].name.toLowerCase())
      ? track.artists[0].name
      : '';
  const fullQuery = `${searchTitle} ${artistName}`.trim();
  const shortTitle = searchTitle.split(/\s+/).slice(0, 3).join(' ').trim();

  // 1. Direct JioSaavn search (saavn.sumit.co & saavn.dev in parallel)
  const saavnQueries = Array.from(new Set([fullQuery, searchTitle, shortTitle])).filter(
    (q) => q && q.length >= 2
  );
  for (const q of saavnQueries) {
    try {
      const [r1, r2] = await Promise.allSettled([
        fetchJsonWithTimeout(
          `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(q)}&limit=10&page=1`,
          4200,
          false
        ),
        fetchJsonWithTimeout(
          `https://saavn.dev/api/search/songs?query=${encodeURIComponent(q)}&limit=10&page=1`,
          3200,
          false
        ),
      ]);
      const rawList: RawSong[] = [
        ...(r1.status === 'fulfilled' && Array.isArray(r1.value?.data?.results)
          ? r1.value.data.results
          : []),
        ...(r2.status === 'fulfilled' && Array.isArray(r2.value?.data?.results)
          ? r2.value.data.results
          : []),
      ];
      const normalized = rawList
        .map(normalizeSong)
        .filter((t): t is Track => t !== null && Boolean(t.audioUrl));
      const nonDerivative = normalized.filter(
        (cand) => !DERIVATIVE_KEYWORDS.some((kw) => cand.title.toLowerCase().includes(kw))
      );
      const bestMatch =
        nonDerivative.find((cand) => computeTitleSimilarity(searchTitle, cand.title) >= 0.45) ||
        nonDerivative[0] ||
        normalized[0];

      if (bestMatch) {
        const chosenUrl = preferHigh
          ? bestMatch.audioUrlHigh || bestMatch.audioUrl
          : bestMatch.audioUrlSaver || bestMatch.audioUrl;
        if (chosenUrl) {
          const allFallbacks = (bestMatch.fallbackAudioUrls || []).filter((u) => u && u !== chosenUrl);
          resolvedAudioCache.set(track.id, {
            playbackMode: 'audio',
            audioUrlHigh: bestMatch.audioUrlHigh || chosenUrl,
            audioUrlSaver: bestMatch.audioUrlSaver || chosenUrl,
            fallbackUrls: allFallbacks,
            youtubeVideoId: track.videoId,
            qualityLabel: bestMatch.qualityLabel || '320kbps',
          });
          return {
            playbackMode: 'audio',
            url: chosenUrl,
            fallbackUrls: allFallbacks,
            youtubeVideoId: track.videoId,
            qualityLabel: bestMatch.qualityLabel || '320kbps',
            audioUrlHigh: bestMatch.audioUrlHigh || chosenUrl,
            audioUrlSaver: bestMatch.audioUrlSaver || chosenUrl,
          };
        }
      }
    } catch {}
  }

  // 2. Server-side Edge JioSaavn + YouTube audio resolver
  for (const q of saavnQueries.slice(0, 2)) {
    try {
      const edgeSaavn = await fetchJsonWithTimeout(
        `${getEdgeApiBase()}/api/stream?saavn=${encodeURIComponent(q)}`,
        4500,
        true
      );
      const edgeUrls: string[] = Array.isArray(edgeSaavn?.urls)
        ? edgeSaavn.urls.filter((u: unknown): u is string => typeof u === 'string' && u.startsWith('http'))
        : [];
      if (edgeUrls.length > 0) {
        resolvedAudioCache.set(track.id, {
          playbackMode: 'audio',
          audioUrlHigh: edgeUrls[0],
          audioUrlSaver: edgeUrls[1] || edgeUrls[0],
          fallbackUrls: edgeUrls.slice(1),
          youtubeVideoId: track.videoId,
          qualityLabel: '320kbps',
        });
        return {
          playbackMode: 'audio',
          url: edgeUrls[0],
          fallbackUrls: edgeUrls.slice(1),
          youtubeVideoId: track.videoId,
          qualityLabel: '320kbps',
          audioUrlHigh: edgeUrls[0],
          audioUrlSaver: edgeUrls[1] || edgeUrls[0],
        };
      }
    } catch {}
  }

  // 3. YouTube / BGM / Phonk stream resolution
  let primaryVideoId =
    track.videoId && /^[a-zA-Z0-9_-]{11}$/.test(track.videoId) ? track.videoId : undefined;
  let fallbackVids: string[] = [];

  if (!primaryVideoId) {
    const ytList = await searchYouTubeMusic(fullQuery || searchTitle);
    if (ytList.length > 0 && ytList[0].videoId) {
      primaryVideoId = ytList[0].videoId;
      fallbackVids = ytList.slice(1, 5).map((t) => t.videoId!).filter(Boolean);
    }
  }

  if (primaryVideoId) {
    const ytStreams = await resolveYouTubeAudioStreams(primaryVideoId);
    if (ytStreams.length > 0) {
      resolvedAudioCache.set(track.id, {
        playbackMode: 'audio',
        audioUrlHigh: ytStreams[0],
        audioUrlSaver: ytStreams[1] || ytStreams[0],
        fallbackUrls: ytStreams.slice(1),
        youtubeVideoId: primaryVideoId,
        fallbackVideoIds: fallbackVids,
        qualityLabel: 'HQ Stream',
      });
      return {
        playbackMode: 'audio',
        url: ytStreams[0],
        fallbackUrls: ytStreams.slice(1),
        youtubeVideoId: primaryVideoId,
        fallbackVideoIds: fallbackVids,
        qualityLabel: 'HQ Stream',
        audioUrlHigh: ytStreams[0],
        audioUrlSaver: ytStreams[1] || ytStreams[0],
      };
    }

    return {
      playbackMode: 'youtube_iframe',
      url: '',
      youtubeVideoId: primaryVideoId,
      fallbackVideoIds: fallbackVids,
      qualityLabel: 'HQ Stream',
    };
  }

  const fallbackPreview = upgradeToHttpsUrl(track.previewUrl || '', true);
  if (fallbackPreview) {
    return {
      playbackMode: 'audio',
      url: fallbackPreview,
      fallbackUrls: [],
      qualityLabel: 'HQ Stream',
      audioUrlHigh: fallbackPreview,
      audioUrlSaver: fallbackPreview,
    };
  }

  return {
    playbackMode: 'audio',
    url: '',
    fallbackUrls: [],
    qualityLabel: 'HQ Stream',
    unavailableReason: 'Full official stream unavailable for this track yet',
  };
}
