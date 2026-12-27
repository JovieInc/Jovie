import 'server-only';

import { musicBrainzBudget } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import type {
  MusicBrainzArtist,
  MusicBrainzRelation,
} from '@/lib/dsp-enrichment/types';
import {
  deezerAlbumsByUpc,
  deezerSearchAlbums,
  spotifyAlbumsByUpc,
  spotifySearchAlbums,
} from './catalog-upc-sources';
import { catalogUrlTarget } from './catalog-url';
import {
  type ArtistCandidate,
  type CatalogAlbum,
  type CatalogTrack,
  type InHouseSources,
  isrcProvenance,
  PROVENANCE_CONFIDENCE,
  type ResolvedArtistMetadata,
  type ResolvedDspLink,
} from './in-house-contracts';
import { lookupIsrcUrlRels } from './isrc-url-rel-source';
import {
  catalogTrackProvider,
  httpsUrl,
  providerForExternalUrl,
  providerForListenUrl,
} from './listen-url';
import { createProviderHealth, providerValue } from './provider-outcome';
import { createProviderReader } from './provider-read';
import { searchTrackEvidence } from './track-name-match';
import { verifyArtistUrl } from './verified-artist';
import { verifyCatalogUrl } from './verified-catalog';

/**
 * Official DSP and MusicBrainz calls only. A third-party link aggregator
 * is omitted: its terms restrict use to build a competing aggregation service.
 */

const TIMEOUT_MS = 8_000;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function artistFromMusicBrainz(artist: MusicBrainzArtist): ArtistCandidate {
  const links = linksFromRelations(artist.relations);
  const externalLinks: ResolvedArtistMetadata['externalLinks'] = (
    artist.relations ?? []
  ).flatMap(relation => {
    const url = relation.ended ? null : httpsUrl(relation.url?.resource);
    return url
      ? [
          {
            url,
            provider: providerForExternalUrl(url),
            relationship: relation.type,
            provenance: 'musicbrainz_url_rel' as const,
          },
        ]
      : [];
  });
  return {
    name: artist.name,
    mbid: artist.id,
    url: links[0]?.url ?? `https://musicbrainz.org/artist/${artist.id}`,
    links,
    metadata: {
      source: 'musicbrainz',
      sourceUrl: `https://musicbrainz.org/artist/${artist.id}`,
      disambiguation: artist.disambiguation ?? null,
      aliases: [
        ...new Set(
          (artist.aliases ?? []).map(alias => alias.name).filter(Boolean)
        ),
      ],
      type: artist.type ?? null,
      country: artist.country ?? null,
      area: artist.area?.name ?? null,
      origin: artist['begin-area']?.name ?? null,
      isnis: artist.isnis ?? [],
      ipis: artist.ipis ?? [],
      wikidataIds: externalLinks.flatMap(link => {
        const url = new URL(link.url);
        const id =
          url.hostname === 'www.wikidata.org' || url.hostname === 'wikidata.org'
            ? /^\/wiki\/(Q\d+)\/?$/.exec(url.pathname)?.[1]
            : null;
        return id ? [id] : [];
      }),
      externalLinks,
      releaseGroups: (artist['release-groups'] ?? []).map(group => ({
        mbid: group.id,
        title: group.title,
        primaryType: group['primary-type'] ?? null,
        firstReleaseDate: group['first-release-date'] ?? null,
      })),
      releaseGroupsComplete:
        artist.releaseGroupsComplete ??
        (artist['release-groups'] !== undefined &&
          artist['release-groups'].length < 25),
    },
  };
}

function isArtistUrl(href: string, provider: string | null): boolean {
  const url = new URL(href);
  if (provider === 'spotify') {
    const artistPath = url.pathname.replace(/^\/intl-([a-z]{2})\//, '/');
    return /^\/artist\/[A-Za-z0-9]{22}\/?$/.test(artistPath);
  }
  if (provider === 'apple_music')
    return /^\/[a-z]{2}\/artist\/(?:[^/]+\/)?(?:id)?\d+\/?$/.test(url.pathname);
  if (provider === 'deezer')
    return /^\/(?:[a-z]{2}\/)?artist\/\d+\/?$/.test(url.pathname);
  return false;
}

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
  kind: 'track' | 'album'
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
    else if (prior?.url !== link.url) unique.set(link.provider, null);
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

function appleTrack(row: Record<string, unknown>): CatalogTrack | null {
  const title = text(row.trackName);
  const artist = text(row.artistName);
  const href = httpsUrl(text(row.trackViewUrl));
  const provider = href ? providerForListenUrl(href) : null;
  if (!title || !artist || !href || !provider) return null;
  return {
    ...searchTrackEvidence(row, 'apple'),
    provider,
    title,
    artist,
    url: href,
    isrc: text(row.isrc)?.toUpperCase() ?? null,
    upc: null,
    provenance: 'apple_music_isrc',
    confidence: PROVENANCE_CONFIDENCE.isrc_exact,
  };
}

/**
 * Apple appends a storefront format label (" - Single", " - EP") to
 * collectionName. It is not part of the release title, and keeping it made
 * every exact-name album search for a single or EP abstain (JOV-7822 benchmark).
 */
export function appleCollectionTitle(value: string | null): string | null {
  return value?.replace(/ - (?:Single|EP)$/, '') || null;
}

function appleAlbum(row: Record<string, unknown>): CatalogAlbum | null {
  const title = appleCollectionTitle(text(row.collectionName));
  const artist = text(row.artistName);
  const href = httpsUrl(text(row.collectionViewUrl));
  const provider = href ? providerForListenUrl(href) : null;
  if (!title || !artist || !href || !provider) return null;
  return {
    provider,
    title,
    artist,
    url: href,
    upc: null,
    provenance: 'upc_exact',
    confidence: PROVENANCE_CONFIDENCE.upc_exact,
  };
}

function rows(payload: unknown): Record<string, unknown>[] {
  if (!payload || typeof payload !== 'object') return [];
  const results = (payload as { results?: unknown }).results;
  return Array.isArray(results)
    ? results.filter(
        (row): row is Record<string, unknown> =>
          Boolean(row) && typeof row === 'object'
      )
    : [];
}

export function createDefaultInHouseSources(
  signal?: AbortSignal
): InHouseSources {
  const health = createProviderHealth();
  const readJson = createProviderReader({
    health,
    signal,
    timeoutMs: TIMEOUT_MS,
  });
  const appleLookup = async (params: string) =>
    rows(
      providerValue(await readJson(`https://itunes.apple.com/lookup?${params}`))
    );
  const albumsByUpc = async (
    upc: string,
    territory = 'US'
  ): Promise<CatalogAlbum[]> => {
    const [appleRows, musicbrainz, spotify, deezer] = await Promise.all([
      appleLookup(
        `upc=${encodeURIComponent(upc)}&entity=album&country=${territory.toLowerCase()}`
      ),
      import('@/lib/dsp-enrichment/providers/musicbrainz').then(module =>
        module
          .lookupMusicBrainzReleaseByBarcode(upc, musicBrainzBudget(signal))
          .catch(() => null)
      ),
      spotifyAlbumsByUpc(upc, signal, health),
      deezerAlbumsByUpc(upc, signal, health),
    ]);
    const apple = appleRows.flatMap(row => {
      const album = appleAlbum(row);
      return album ? [{ ...album, upc }] : [];
    })[0];
    const albums: CatalogAlbum[] = [
      ...(apple ? [apple] : []),
      ...spotify,
      ...deezer,
    ];
    if (!musicbrainz?.artist || musicbrainz.barcode !== upc) return albums;
    for (const rel of catalogLinksFromRelations(
      musicbrainz.relations,
      'album'
    )) {
      if (albums.some(album => album.provider === rel.provider)) continue;
      albums.push({
        ...rel,
        title: musicbrainz.title,
        artist: musicbrainz.artist,
        upc,
      });
    }
    return albums;
  };
  return {
    health,
    async trackByIsrc(isrc, territory) {
      const {
        lookupAppleMusicByIsrcOutcome,
        lookupDeezerByIsrcOutcome,
        lookupSpotifyByIsrcOutcome,
      } = await import('@/lib/discography/provider-links');
      const [appleOutcome, deezerOutcome, spotifyOutcome] = await Promise.all([
        lookupAppleMusicByIsrcOutcome(isrc, {
          storefront: territory.toLowerCase(),
          signal,
          health,
        }),
        lookupDeezerByIsrcOutcome(isrc, { signal, health }),
        lookupSpotifyByIsrcOutcome(isrc, { market: territory, signal }),
      ]);
      health.record('spotify', spotifyOutcome);
      const apple = providerValue(appleOutcome);
      const deezer = providerValue(deezerOutcome);
      const spotify = providerValue(spotifyOutcome);
      const name = {
        title: apple?.trackName ?? deezer?.title ?? isrc,
        artist: apple?.artistName ?? deezer?.artistName ?? '',
      };
      const tracks: CatalogTrack[] = [];
      if (apple?.url && apple.trackName && apple.artistName) {
        const href = httpsUrl(apple.url);
        if (href) {
          tracks.push({
            provider: 'apple_music',
            title: apple.trackName,
            artist: apple.artistName,
            url: href,
            isrc,
            upc: null,
            provenance: 'apple_music_isrc',
            confidence: PROVENANCE_CONFIDENCE.isrc_exact,
          });
        }
      }
      const isrcRows = [
        ['deezer', deezer],
        ['spotify', spotify],
      ] as const;
      for (const [provider, row] of isrcRows) {
        const href = row?.url ? httpsUrl(row.url) : null;
        if (!href) continue;
        tracks.push({
          provider,
          title:
            provider === 'deezer' ? (deezer?.title ?? name.title) : name.title,
          artist:
            provider === 'deezer'
              ? (deezer?.artistName ?? name.artist)
              : name.artist,
          url: href,
          isrc,
          upc: null,
          provenance: isrcProvenance(provider, deezer?.readable),
          confidence: PROVENANCE_CONFIDENCE.isrc_exact,
        });
      }
      return tracks;
    },
    async trackByUrl(url, territory) {
      const href = httpsUrl(url);
      const provider = href
        ? (catalogTrackProvider(href) ?? providerForListenUrl(href))
        : null;
      return href && provider
        ? verifyCatalogUrl(href, provider, 'track', territory, signal)
        : null;
    },
    async searchTracks(artist, title, territory = 'US') {
      const term = `${artist} ${title}`.trim();
      const [applePayload, deezerPayloadOutcome] = await Promise.all([
        readJson(
          `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=8&country=${territory.toLowerCase()}`
        ),
        readJson(
          `https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=8`
        ),
      ]);
      const apple = rows(providerValue(applePayload)).flatMap(row => {
        const track = appleTrack({ ...row });
        return track
          ? [
              {
                ...track,
                provenance: 'exact_name',
                confidence: PROVENANCE_CONFIDENCE.exact_name,
              },
            ]
          : [];
      });
      const deezerPayload = providerValue(deezerPayloadOutcome);
      const deezerRows =
        deezerPayload && typeof deezerPayload === 'object'
          ? (deezerPayload as { data?: unknown }).data
          : [];
      const deezer = (Array.isArray(deezerRows) ? deezerRows : []).flatMap(
        row => {
          if (!row || typeof row !== 'object') return [];
          const record = row as Record<string, unknown>;
          const name = text(record.title);
          const artistName = text(
            (record.artist as { name?: unknown } | undefined)?.name
          );
          const link = httpsUrl(text(record.link));
          if (!name || !artistName || !link) return [];
          return [
            {
              ...searchTrackEvidence(record, 'deezer'),
              provider: 'deezer',
              title: name,
              artist: artistName,
              url: link,
              isrc: text(record.isrc)?.toUpperCase() ?? null,
              upc: null,
              provenance: 'exact_name',
              confidence: PROVENANCE_CONFIDENCE.exact_name,
            } satisfies CatalogTrack,
          ];
        }
      );
      return [...apple, ...deezer];
    },
    albumsByUpc,
    async albumByUpc(upc, territory = 'US') {
      return (await albumsByUpc(upc, territory))[0] ?? null;
    },
    async albumByUrl(url, territory) {
      const href = httpsUrl(url);
      const provider = href ? providerForListenUrl(href) : null;
      return href && provider
        ? verifyCatalogUrl(href, provider, 'album', territory, signal)
        : null;
    },
    async searchAlbums(artist, title, territory = 'US') {
      const [payload, spotify, deezer] = await Promise.all([
        readJson(
          `https://itunes.apple.com/search?term=${encodeURIComponent(`${artist} ${title}`)}&entity=album&limit=8&country=${territory.toLowerCase()}`
        ),
        spotifySearchAlbums(artist, title, signal, health),
        deezerSearchAlbums(artist, title, signal, health),
      ]);
      const apple = rows(providerValue(payload)).flatMap(row => {
        const album = appleAlbum(row);
        return album
          ? [
              {
                ...album,
                provenance: 'exact_name',
                confidence: PROVENANCE_CONFIDENCE.exact_name,
              },
            ]
          : [];
      });
      return [...apple, ...spotify, ...deezer];
    },
    async artistCandidates(name) {
      const { matchMusicBrainzArtistByName } = await import(
        '@/lib/dsp-enrichment/providers/musicbrainz'
      );
      const matched = await matchMusicBrainzArtistByName(
        name,
        musicBrainzBudget(signal)
      );
      if (matched?.status === 'ambiguous') {
        return matched.artists.map(artist => ({
          name: artist.name,
          url: `https://musicbrainz.org/artist/${artist.id}`,
          mbid: artist.id,
          links: [],
        }));
      }
      const candidates: ArtistCandidate[] = [];
      if (matched?.status === 'found')
        candidates.push(artistFromMusicBrainz(matched.artist));
      const applePayload = await readJson(
        `https://itunes.apple.com/search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=5&country=us`
      );
      for (const row of rows(providerValue(applePayload))) {
        const artistName = text(row.artistName);
        const href = httpsUrl(text(row.artistLinkUrl));
        if (!artistName || !href) continue;
        candidates.push({
          name: artistName,
          url: href,
          mbid: null,
          links: [
            {
              provider: 'apple_music',
              url: href,
              provenance: 'exact_name',
              confidence: PROVENANCE_CONFIDENCE.exact_name,
            },
          ],
        });
      }
      return candidates;
    },
    async artistByUrl(url) {
      const href = httpsUrl(url);
      if (!href) return [];
      const { getMusicBrainzArtist, lookupMusicBrainzArtistsByUrl } =
        await import('@/lib/dsp-enrichment/providers/musicbrainz');
      const parsed = new URL(href);
      const mbid =
        parsed.hostname === 'musicbrainz.org'
          ? /^\/artist\/([0-9a-f-]{36})\/?$/i.exec(parsed.pathname)?.[1]
          : null;
      if (parsed.hostname === 'musicbrainz.org') {
        if (!mbid) return [];
        const artist = await getMusicBrainzArtist(mbid, {
          includeReleaseGroups: true,
          signal: musicBrainzBudget(signal),
        });
        return artist ? [artistFromMusicBrainz(artist)] : [];
      }
      const provider = providerForListenUrl(href);
      // A track or album on a known DSP must not become an artist identity.
      if (
        provider &&
        ['spotify', 'apple_music', 'deezer'].includes(provider) &&
        !isArtistUrl(href, provider)
      )
        return [];
      const matches = await lookupMusicBrainzArtistsByUrl(
        href,
        musicBrainzBudget(signal)
      );
      if (matches.length > 1)
        return matches.map(artist => ({
          name: artist.name,
          mbid: artist.id,
          url: `https://musicbrainz.org/artist/${artist.id}`,
          links: [],
        }));
      const only = matches[0];
      if (only) {
        const artist = await getMusicBrainzArtist(only.id, {
          includeReleaseGroups: true,
          waitForQuota: true,
          signal: musicBrainzBudget(signal),
        });
        if (!artist) return [];
        const candidate = artistFromMusicBrainz(artist);
        return [
          {
            ...candidate,
            links: [
              ...candidate.links,
              ...(provider && isArtistUrl(href, provider)
                ? [
                    {
                      provider,
                      url: href,
                      provenance: 'input_url',
                      confidence: PROVENANCE_CONFIDENCE.input_url,
                    },
                  ]
                : []),
            ],
          },
        ];
      }
      if (!provider || !isArtistUrl(href, provider)) return [];
      const verified = await verifyArtistUrl(href, provider, signal);
      return verified ? [verified] : [];
    },
    async artistByMbid(mbid) {
      const { getMusicBrainzArtist } = await import(
        '@/lib/dsp-enrichment/providers/musicbrainz'
      );
      const artist = await getMusicBrainzArtist(mbid, {
        includeReleaseGroups: true,
        signal: musicBrainzBudget(signal),
      });
      if (!artist) return null;
      return artistFromMusicBrainz(artist);
    },
    async urlRelsForIsrc(isrc) {
      return lookupIsrcUrlRels({
        isrc,
        signal,
        linksFromRelations: relations =>
          catalogLinksFromRelations(relations, 'track'),
        record: health.record.bind(health),
      });
    },
  };
}
