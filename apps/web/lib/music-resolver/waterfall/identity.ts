export interface WaterfallIdentity {
  platform:
    | 'youtube'
    | 'soundcloud'
    | 'bandcamp'
    | 'tidal'
    | 'amazon_music'
    | 'audiomack'
    | 'tiktok'
    | 'instagram'
    | 'x'
    | 'twitch';
  kind: 'track' | 'album' | 'artist' | 'creator';
  id: string;
  url: string;
  artist?: string;
}

const SLUG = /^[a-z0-9][a-z0-9_-]{0,127}$/i;
const YOUTUBE_VIDEO = /^[\w-]{11}$/;
const YOUTUBE_CHANNEL = /^UC[\w-]{22}$/;
const SOUNDCLOUD_RESERVED = new Set([
  'charts',
  'discover',
  'feed',
  'jobs',
  'library',
  'pages',
  'search',
  'stations',
  'stream',
  'terms-of-use',
  'upload',
  'you',
]);
const BANDCAMP_RESERVED = new Set([
  'bandcamp',
  'blog',
  'daily',
  'discover',
  'fan',
  'help',
  'login',
  'signup',
  'www',
]);
const SOCIAL = {
  tiktok: { handle: /^@[a-z0-9_][a-z0-9_.]{0,23}$/i, reserved: [] },
  instagram: {
    handle: /^[a-z0-9_][a-z0-9_.]{0,29}$/i,
    reserved: [
      'about',
      'accounts',
      'direct',
      'explore',
      'p',
      'reel',
      'reels',
      'stories',
      'tv',
    ],
  },
  x: {
    handle: /^[a-z0-9_]{1,15}$/i,
    reserved: [
      'compose',
      'explore',
      'home',
      'i',
      'intent',
      'login',
      'messages',
      'search',
      'settings',
      'share',
      'signup',
    ],
  },
  twitch: {
    handle: /^[a-z0-9_]{1,25}$/i,
    reserved: [
      'directory',
      'downloads',
      'inventory',
      'jobs',
      'search',
      'settings',
      'subscriptions',
      'turbo',
      'videos',
    ],
  },
};

function youtube(
  host: string,
  path: string,
  url: URL
): WaterfallIdentity | null {
  let videoId: string | undefined;
  if (host === 'youtu.be') {
    videoId = path.slice(1);
  } else if (path === '/watch') {
    const ids = url.searchParams.getAll('v');
    if (ids.length === 1) videoId = ids[0];
  }
  if (videoId && YOUTUBE_VIDEO.test(videoId)) {
    return {
      platform: 'youtube',
      kind: 'track',
      id: videoId,
      url: `https://www.youtube.com/watch?v=${videoId}`,
    };
  }
  if (host === 'youtu.be' || host === 'music.youtube.com') return null;

  const channelId = /^\/channel\/([^/]+)$/.exec(path)?.[1];
  if (channelId && YOUTUBE_CHANNEL.test(channelId)) {
    return {
      platform: 'youtube',
      kind: 'creator',
      id: channelId,
      url: `https://www.youtube.com/channel/${channelId}`,
    };
  }
  if (/^\/@[a-z0-9_][a-z0-9_.-]{2,29}$/i.test(path)) {
    const handle = path.slice(1).toLowerCase();
    return {
      platform: 'youtube',
      kind: 'creator',
      id: handle,
      url: `https://www.youtube.com/${handle}`,
    };
  }
  return null;
}

function platformPath(
  host: string,
  path: string,
  pathToKind: Readonly<Record<string, WaterfallIdentity['kind']>>,
  idPattern: RegExp,
  platform: 'tidal' | 'amazon_music'
): WaterfallIdentity | null {
  const [, type, rawId, ...extra] = path.split('/');
  if (!type || !rawId || extra.length || !idPattern.test(rawId)) return null;
  if (!Object.hasOwn(pathToKind, type)) return null;
  const kind = pathToKind[type];
  if (!kind) return null;
  const id = platform === 'amazon_music' ? rawId.toUpperCase() : rawId;
  return { platform, kind, id, url: `https://${host}/${type}/${id}` };
}

export function canonicalizeWaterfallUrl(
  input: string
): WaterfallIdentity | null {
  if (
    input.length > 2048 ||
    !/^https?:\/\//i.test(input) ||
    /[\s\\]/.test(input)
  )
    return null;
  const url = URL.parse(input);
  if (!url || url.username || url.password || url.port) return null;
  const host = url.hostname;
  if (url.pathname.includes('//')) return null;
  const path = url.pathname.replace(/\/$/, '');
  if (
    [
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'youtu.be',
    ].includes(host)
  ) {
    return youtube(host, path, url);
  }
  const [, first, second, third, ...extra] = path.split('/');
  if (!first || (!SLUG.test(first) && !first.startsWith('@'))) return null;

  if (
    ['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'].includes(host)
  ) {
    if (
      SOUNDCLOUD_RESERVED.has(first.toLowerCase()) ||
      !SLUG.test(first) ||
      third
    )
      return null;
    if (second && SLUG.test(second)) {
      const id = `${first}/${second}`;
      return {
        platform: 'soundcloud',
        kind: 'track',
        id,
        url: `https://soundcloud.com/${id}`,
        artist: first,
      };
    }
    if (!second)
      return {
        platform: 'soundcloud',
        kind: 'creator',
        id: first,
        url: `https://soundcloud.com/${first}`,
      };
    return null;
  }

  const band = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.bandcamp\.com$/.exec(
    host
  )?.[1];
  if (
    band &&
    !BANDCAMP_RESERVED.has(band) &&
    !third &&
    (first === 'track' || first === 'album') &&
    second &&
    SLUG.test(second)
  ) {
    return {
      platform: 'bandcamp',
      kind: first,
      id: `${band}/${first}/${second}`,
      url: `https://${host}/${first}/${second}`,
      artist: band,
    };
  }
  if (['tidal.com', 'www.tidal.com', 'listen.tidal.com'].includes(host)) {
    const result = platformPath(
      'tidal.com',
      path.replace(/^\/browse\//, '/'),
      { track: 'track', album: 'album', artist: 'artist' },
      /^[1-9][0-9]{0,19}$/,
      'tidal'
    );
    if (result)
      result.url = result.url.replace('tidal.com/', 'tidal.com/browse/');
    return result;
  }
  if (host === 'music.amazon.com') {
    const track = url.searchParams.getAll('trackAsin');
    if (first === 'albums' && track.length > 0) {
      if (track.length !== 1 || !/^[a-z0-9]{10}$/i.test(track[0] ?? ''))
        return null;
      const album = platformPath(
        host,
        path,
        { albums: 'album' },
        /^[a-z0-9]{10}$/i,
        'amazon_music'
      );
      const id = track[0]?.toUpperCase();
      return album && id
        ? { ...album, kind: 'track', id, url: `${album.url}?trackAsin=${id}` }
        : null;
    }
    return platformPath(
      host,
      path,
      { tracks: 'track', albums: 'album', artists: 'artist' },
      /^[a-z0-9]{10}$/i,
      'amazon_music'
    );
  }
  if (host === 'audiomack.com' || host === 'www.audiomack.com') {
    if (
      !SLUG.test(first) ||
      [
        'accounts',
        'browse',
        'discover',
        'search',
        'trending',
        'upload',
      ].includes(first.toLowerCase())
    )
      return null;
    if (!second)
      return {
        platform: 'audiomack',
        kind: 'artist',
        id: first,
        url: `https://audiomack.com/${first}`,
      };
    if (
      extra.length ||
      !third ||
      !SLUG.test(third) ||
      (second !== 'song' && second !== 'album')
    )
      return null;
    const id = `${first}/${second}/${third}`;
    return {
      platform: 'audiomack',
      kind: second === 'song' ? 'track' : 'album',
      id,
      url: `https://audiomack.com/${id}`,
      artist: first,
    };
  }
  if (second !== undefined) return null;
  const domain = host.replace(/^www\./, '');
  const social =
    domain === 'twitch.tv'
      ? 'twitch'
      : domain === 'twitter.com' || domain === 'x.com'
        ? 'x'
        : domain === 'tiktok.com'
          ? 'tiktok'
          : domain === 'instagram.com'
            ? 'instagram'
            : undefined;
  if (!social) return null;
  const handle = first.toLowerCase();
  const {
    handle: pattern,
    reserved,
  }: {
    handle: RegExp;
    reserved: readonly string[];
  } = SOCIAL[social];
  if (!pattern.test(handle) || reserved.includes(handle)) return null;
  return {
    platform: social,
    kind: 'creator',
    id: handle.replace(/^@/, ''),
    url: `https://${social === 'x' ? 'x.com' : `www.${domain}`}/${handle}`,
  };
}
