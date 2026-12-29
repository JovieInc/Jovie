import 'server-only';

import { DSP_REGISTRY, getRegistryEntry } from '@/lib/dsp-registry';
import type { InHouseResolution } from './in-house-contracts';
import {
  coreArtistMetadataSchema,
  musicResolveOutputSchema,
} from './public-schemas';

/** These are the existing resolver's core evidence kinds, not source resale grants. */
const CORE_LINK_PROVENANCE = new Set([
  'apple_music_isrc',
  'deezer_isrc',
  'exact_name',
  'input_url',
  'musicbrainz_url_rel',
  'spotify_isrc',
  'upc_exact',
]);

const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

function isYoutubeWatchHost(hostname: string): boolean {
  return (
    hostname === 'youtube.com' ||
    hostname === 'www.youtube.com' ||
    hostname === 'm.youtube.com' ||
    hostname === 'music.youtube.com'
  );
}

/**
 * Query strings can carry credentials. Keep only the identity parameter.
 * null omits the link: a watch URL with a missing or invalid video id is not
 * a catalog link. An empty list keeps the path and drops the query.
 * Must stay aligned with projectScoredUrl in scripts/smart-link-eval/score.mjs.
 */
function preservedQuery(
  url: URL,
  provider?: string
): Array<[string, string]> | null {
  if (provider === 'apple_music') {
    const track = url.searchParams.get('i');
    return track && /^\d+$/.test(track) ? [['i', track]] : [];
  }
  if (isYoutubeWatchHost(url.hostname) && /^\/watch\/?$/.test(url.pathname)) {
    const ids = url.searchParams.getAll('v');
    const videoId = ids[0];
    if (ids.length !== 1 || !videoId || !YOUTUBE_VIDEO_ID.test(videoId)) {
      return null;
    }
    url.pathname = '/watch';
    return [['v', videoId]];
  }
  if (url.hostname === 'youtu.be') {
    const videoId = url.pathname.split('/').filter(Boolean)[0] ?? '';
    if (!YOUTUBE_VIDEO_ID.test(videoId)) return null;
    url.pathname = `/${videoId}`;
    return [];
  }
  return [];
}

function coreUrl(value: string, provider?: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port)
    return null;
  const entry = provider ? getRegistryEntry(provider) : undefined;
  const musicbrainz =
    provider === undefined &&
    url.hostname === 'musicbrainz.org' &&
    /^\/artist\/[0-9a-f-]+\/?$/i.test(url.pathname);
  const catalog =
    entry?.showOnListenPage && entry.domains.includes(url.hostname);
  // A provider label cannot disguise a social, private or arbitrary destination.
  if (!musicbrainz && !catalog) return null;
  const preserved = preservedQuery(url, provider);
  if (!preserved) return null;
  url.search = '';
  url.hash = '';
  for (const [key, param] of preserved) url.searchParams.set(key, param);
  return url.href;
}

/**
 * Every no-auth public transport receives this projection, including callers
 * carrying a cookie or key. A creator plan is not a data SKU. Expanded graph
 * access stays unavailable until canonical billing and source rights grant it.
 * Apply after resolution/cache joins; never serialize the enriched object.
 */
export function projectPublicMusic(result: InHouseResolution) {
  const links = result.links.flatMap(link => {
    const url = coreUrl(link.url, link.provider);
    return url && CORE_LINK_PROVENANCE.has(link.provenance)
      ? [
          {
            provider: link.provider,
            url,
            provenance: link.provenance,
            confidence: link.confidence,
          },
        ]
      : [];
  });
  const candidates = result.candidates.flatMap(candidate => {
    const catalogUrl =
      coreUrl(candidate.url) ?? getCatalogCandidateUrl(candidate.url);
    return catalogUrl
      ? [{ title: candidate.title, artist: candidate.artist, url: catalogUrl }]
      : [];
  });
  const metadata = result.artistMetadata;
  const sourceUrl = metadata && coreUrl(metadata.sourceUrl);
  const artistMetadata =
    metadata && sourceUrl
      ? coreArtistMetadataSchema.strip().parse({ ...metadata, sourceUrl })
      : undefined;

  const { degraded: reported, ...rest } = result;
  return musicResolveOutputSchema.strip().parse({
    ...rest,
    ...(reported?.length ? { degraded: reported } : {}),
    status:
      (result.status === 'resolved' &&
        links.length === 0 &&
        !(result.kind === 'artist' && result.mbid)) ||
      (result.status === 'ambiguous' && candidates.length === 0)
        ? 'no_match'
        : result.status,
    links,
    candidates,
    candidateCount: Math.max(candidates.length, links.length),
    confidence: links.reduce(
      (highest, link) => Math.max(highest, link.confidence),
      0
    ),
    // Rebuild rather than copying a map that may contain joined social facts.
    provenance: Object.fromEntries(
      links.map(link => [link.provider, link.provenance])
    ),
    artistMetadata,
  });
}

function getCatalogCandidateUrl(value: string): string | null {
  // Reuse the canonical provider registry rather than maintaining a host list.
  // Importing the registry here does not confer source use/redistribution rights.
  for (const entry of DSP_REGISTRY) {
    const url = coreUrl(value, entry.key);
    if (url) return url;
  }
  return null;
}
