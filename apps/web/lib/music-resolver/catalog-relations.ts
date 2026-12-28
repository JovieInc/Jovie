import type { MusicBrainzRelation } from '@/lib/dsp-enrichment/types';
import { catalogUrlTarget } from './catalog-url';
import {
  PROVENANCE_CONFIDENCE,
  type ResolvedDspLink,
} from './in-house-contracts';
import { httpsUrl, providerForListenUrl } from './listen-url';

function linkFromRelation(
  relation: MusicBrainzRelation
): ResolvedDspLink | null {
  if (relation.ended) return null;
  const resource = relation.url?.resource;
  if (!resource) return null;
  const href = httpsUrl(resource);
  const provider = href ? providerForListenUrl(href) : null;
  if (!href || !provider) return null;
  return {
    provider,
    url: href,
    provenance: 'musicbrainz_url_rel',
    confidence: PROVENANCE_CONFIDENCE.musicbrainz_url_rel,
  };
}

export function linksFromRelations(
  relations: readonly MusicBrainzRelation[] | undefined
): ResolvedDspLink[] {
  return (relations ?? []).flatMap(relation => {
    const link = linkFromRelation(relation);
    return link ? [link] : [];
  });
}

const CATALOG_RELATIONS = new Set([
  'streaming',
  'streaming music',
  'free streaming',
  'download',
  'download for free',
  'purchase',
  'purchase for download',
  'purchase for mail-order',
]);

export function catalogLinksFromRelations(
  relations: readonly MusicBrainzRelation[] | undefined,
  kind: 'track' | 'album',
  allowRecordingAlternates = false
): ResolvedDspLink[] {
  const unique = new Map<string, ResolvedDspLink | null>();
  for (const link of linksFromRelations(
    relations?.filter(rel => CATALOG_RELATIONS.has(rel.type))
  )) {
    const url = new URL(link.url);
    const parts = url.pathname.split('/').filter(Boolean);
    const catalog = catalogUrlTarget(link.url);
    if (
      catalog
        ? catalog.kind !== kind
        : !matchesDestination(url, parts, link.provider, kind)
    )
      continue;
    const prior = unique.get(link.provider);
    if (prior === undefined) unique.set(link.provider, link);
    else if (!allowRecordingAlternates && prior?.url !== link.url)
      unique.set(link.provider, null);
  }
  return [...unique.values()].filter(link => link !== null);
}

function matchesDestination(
  url: URL,
  parts: string[],
  provider: string,
  kind: 'track' | 'album'
) {
  if (provider === 'soundcloud') {
    return (
      !['search', 'discover', 'you', 'charts', 'stations', 'stream'].includes(
        parts[0] ?? ''
      ) &&
      (kind === 'track'
        ? parts.length === 2 &&
          ![
            'sets',
            'likes',
            'tracks',
            'reposts',
            'albums',
            'popular-tracks',
          ].includes(parts[1] ?? '')
        : parts.length === 3 && parts[1] === 'sets')
    );
  }
  if (provider === 'bandcamp') return parts.length === 2 && parts[0] === kind;
  if (provider === 'amazon')
    return /^\/(?:gp\/product|dp)\/[A-Z0-9]{10}\/?$/.test(url.pathname);
  if (provider === 'amazon_music' && url.searchParams.has('trackAsin'))
    return (
      kind === 'track' &&
      /^[A-Z0-9]{10}$/.test(url.searchParams.get('trackAsin') ?? '')
    );
  if (provider === 'pandora')
    return (kind === 'track' ? /^TR/ : /^AL/).test(parts.at(-1) ?? '');
  if (provider === 'youtube' || provider === 'youtube_music')
    return (
      kind === 'album' &&
      url.pathname === '/playlist' &&
      !!url.searchParams.get('list')
    );
  return (
    kind === 'track'
      ? /\/(?:tracks?|songs?)\/[^/]+/
      : /\/(?:albums?|release)\/[^/]+/
  ).test(url.pathname);
}
