// Transport fixtures only: the application's provider clients and importers still run.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

const catalog = JSON.parse(
  readFileSync(new URL('./spotify/catalog.json', import.meta.url))
);
const musicfetch = JSON.parse(
  readFileSync(new URL('./musicfetch/artist.json', import.meta.url))
);
const images = [
  {
    url: 'https://i.scdn.co/image/golden-path-fixture',
    width: 640,
    height: 640,
  },
];
const page = (items, limit = 50) => ({
  items,
  total: items.length,
  limit,
  offset: 0,
  next: null,
  previous: null,
});
const artists = catalog.artists.map(a => ({
  ...a,
  type: 'artist',
  uri: `spotify:artist:${a.id}`,
  genres: ['indie pop'],
  followers: { total: 1200 },
  popularity: 25,
  images,
  external_urls: { spotify: `https://open.spotify.com/artist/${a.id}` },
}));
const albumId = artist =>
  `${catalog.albumId.slice(0, -1)}${artists.indexOf(artist) + 1}`;
const trackId = artist =>
  `${catalog.trackId.slice(0, -1)}${artists.indexOf(artist) + 1}`;
const album = artist => ({
  id: albumId(artist),
  name: catalog.name,
  type: 'album',
  album_type: 'single',
  artists: [artist],
  images,
  release_date: catalog.release_date,
  release_date_precision: 'day',
  total_tracks: 1,
  available_markets: ['US'],
  external_urls: {
    spotify: `https://open.spotify.com/album/${albumId(artist)}`,
  },
  uri: `spotify:album:${albumId(artist)}`,
  label: 'Fixture Records',
  copyrights: [],
});
const track = artist => ({
  id: trackId(artist),
  name: 'Golden Path Fixture Track',
  type: 'track',
  artists: [artist],
  album: album(artist),
  duration_ms: 180000,
  track_number: 1,
  disc_number: 1,
  explicit: false,
  preview_url: null,
  available_markets: ['US'],
  external_ids: {
    isrc: `${catalog.isrc.slice(0, -1)}${artists.indexOf(artist) + 1}`,
  },
  external_urls: {
    spotify: `https://open.spotify.com/track/${trackId(artist)}`,
  },
  uri: `spotify:track:${trackId(artist)}`,
});

export function providerResponse(url, method = 'GET') {
  const path = url.pathname;
  if (path === '/spotify/api/token' && method === 'POST')
    return {
      access_token: 'fixture-token',
      token_type: 'Bearer',
      expires_in: 3600,
    };
  if (method !== 'GET') throw new Error('Fixture refuses provider mutation');
  const id = path.split('/')[4];
  const artist =
    artists.find(a => a.id === id || albumId(a) === id || trackId(a) === id) ??
    artists[0];
  if (path === '/spotify/v1/search') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    return {
      artists: page(artists.filter(a => q.includes(a.name.toLowerCase()))),
    };
  }
  if (path === '/spotify/v1/artists')
    return {
      artists: (url.searchParams.get('ids') ?? '').split(',').map(id => {
        const match = artists.find(a => a.id === id);
        if (!match) throw new Error('Unknown fixture artist');
        return match;
      }),
    };
  if (path === `/spotify/v1/artists/${artist.id}`) return artist;
  if (path === `/spotify/v1/artists/${artist.id}/albums`)
    return page([album(artist)], Number(url.searchParams.get('limit') ?? 10));
  if (path === `/spotify/v1/artists/${artist.id}/top-tracks`)
    return { tracks: [track(artist)] };
  if (path === `/spotify/v1/albums/${albumId(artist)}`)
    return { ...album(artist), tracks: page([track(artist)]) };
  if (path === `/spotify/v1/albums/${albumId(artist)}/tracks`)
    return page([track(artist)]);
  if (path === '/spotify/v1/albums')
    return {
      albums: (url.searchParams.get('ids') ?? '').split(',').map(id => {
        const selected = artists.find(a => albumId(a) === id);
        if (!selected) throw new Error('Unknown fixture album');
        return { ...album(selected), tracks: page([track(selected)]) };
      }),
    };
  if (path === `/spotify/v1/tracks/${trackId(artist)}`) return track(artist);
  if (path === '/spotify/v1/tracks')
    return {
      tracks: (url.searchParams.get('ids') ?? '').split(',').map(id => {
        const selected = artists.find(a => trackId(a) === id);
        if (!selected) throw new Error('Unknown fixture track');
        return track(selected);
      }),
    };
  if (path === '/musicfetch/url') {
    const target = new URL(url.searchParams.get('url'));
    const selected = artists.find(a => target.pathname === `/artist/${a.id}`);
    if (target.hostname !== 'open.spotify.com' || !selected)
      throw new Error('Unknown MusicFetch fixture input');
    return {
      result: {
        ...musicfetch.result,
        name: selected.name,
        services: {
          ...musicfetch.result.services,
          spotify: { id: selected.id, link: selected.external_urls.spotify },
        },
      },
    };
  }
  throw new Error(`Unrecorded provider endpoint: ${path}`);
}

export async function startProviderServer() {
  const server = createServer((req, res) => {
    try {
      if (req.url === '/image/golden-path-fixture') {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(
          readFileSync(
            new URL(
              '../../public/brand-logos/black-hole-recordings.png',
              import.meta.url
            )
          )
        );
        return;
      }
      const result = providerResponse(
        new URL(req.url, 'http://127.0.0.1'),
        req.method
      );
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(result));
    } catch {
      res.writeHead(501, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unrecorded provider fixture request' }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  server.unref();
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

export function fixtureFetch(origin, transport) {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const provider = {
      'accounts.spotify.com': 'spotify',
      'api.spotify.com': 'spotify',
      'api.musicfetch.io': 'musicfetch',
      'i.scdn.co': '',
    }[url.hostname];
    if (provider === undefined) return transport(input, init);
    // Never send provider credentials to the fixture server.
    return transport(
      `${origin}${provider ? `/${provider}` : ''}${url.pathname}${url.search}`,
      {
        method:
          init?.method ?? (input instanceof Request ? input.method : 'GET'),
        signal: init?.signal,
      }
    );
  };
}
