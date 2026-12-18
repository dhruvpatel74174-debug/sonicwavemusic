export async function onRequestGet(context: { request: Request }) {
  const url = new URL(context.request.url);
  const platform = url.searchParams.get('platform');
  const id = url.searchParams.get('id');

  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  };

  if (platform !== 'spotify' || !id || !/^[a-zA-Z0-9]{22}$/.test(id)) {
    return new Response(JSON.stringify({ error: 'Invalid playlist ID' }), {
      status: 400,
      headers,
    });
  }

  try {
    const embedUrl = `https://open.spotify.com/embed/playlist/${id}`;
    const res = await fetch(embedUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    });

    if (res.status === 404 || res.status === 403) {
      return new Response(JSON.stringify({ isPrivate: true, tracks: [] }), {
        status: 200,
        headers,
      });
    }

    const html = await res.text();
    const match = html.match(
      /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/
    );

    if (!match?.[1]) {
      return new Response(JSON.stringify({ isPrivate: true, tracks: [] }), {
        status: 200,
        headers,
      });
    }

    const nextData = JSON.parse(match[1]);
    const entity = nextData?.props?.pageProps?.state?.data?.entity;

    if (!entity || !Array.isArray(entity.trackList)) {
      return new Response(JSON.stringify({ isPrivate: true, tracks: [] }), {
        status: 200,
        headers,
      });
    }

    const tracks = entity.trackList
      .map((t: any) => ({
        title: (t?.title || '').trim(),
        artist: (t?.subtitle || '').trim(),
      }))
      .filter((t: { title: string; artist: string }) => Boolean(t.title));
    
    return new Response(
      JSON.stringify({
        title: entity.name || entity.title || 'Spotify Playlist',
        coverImage: entity.coverArt?.sources?.[0]?.url || '',
        tracks,
        isPrivate: false,
      }),
      { status: 200, headers }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: 'Failed to fetch Spotify playlist', tracks: [] }),
      { status: 500, headers }
    );
  }
}
