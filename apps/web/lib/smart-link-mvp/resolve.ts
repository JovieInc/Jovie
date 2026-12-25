import 'server-only';

import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import {
  resolveSmartLinkCreation,
  type SmartLinkCreationQuery,
  type SmartLinkCreationResult,
} from '@/lib/music-resolver/smart-link';
import type { LinkCandidate } from './contract';
import { splitArtistTitle } from './match';
import { providerKeyForUrl } from './parse-input';
import type {
  ResolvedRelease,
  ResolveResult,
  SmartLinkResolver,
  TrackSearchHit,
} from './types';

function failure(
  code:
    | 'NOT_FOUND'
    | 'UNSUPPORTED_INPUT'
    | 'BUDGET_EXHAUSTED'
    | 'UPSTREAM_FAILURE'
): ResolveResult<never> {
  return {
    ok: false,
    code,
    retryable: code !== 'NOT_FOUND' && code !== 'UNSUPPORTED_INPUT',
  };
}

function labelFor(key: string): string {
  const config = PROVIDER_CONFIG[key as ProviderKey];
  return config?.label ?? key;
}

function releaseFromResolved(
  result: Extract<SmartLinkCreationResult, { status: 'resolved' }>,
  fallbackUrl?: string
): ResolvedRelease | null {
  if (result.providers.length === 0) return null;
  const providerKey =
    result.providers
      .map(provider => providerKeyForUrl(provider.url))
      .find(Boolean) ?? (fallbackUrl ? providerKeyForUrl(fallbackUrl) : null);
  return {
    title: result.title,
    artist: result.artist,
    artworkUrl: null,
    isrc: result.isrc,
    upc: result.upc,
    providerKey,
    providers: result.providers.map(provider => ({
      key: provider.key,
      label: labelFor(provider.key),
      url: provider.url,
    })),
  };
}

function candidatesFromChoices(
  result: Extract<SmartLinkCreationResult, { status: 'choices' }>
): LinkCandidate[] {
  return result.candidates.map((candidate, index) => ({
    id: candidate.url || `choice:${index}`,
    name: candidate.title,
    artist: candidate.artist,
    url: candidate.url,
    artworkUrl: null,
  }));
}

function mapResolved(
  result: SmartLinkCreationResult,
  fallbackUrl?: string
): ResolveResult<ResolvedRelease> {
  if (result.status === 'upstream_failure') return failure('UPSTREAM_FAILURE');
  if (result.status === 'unsupported') return failure('UNSUPPORTED_INPUT');
  if (result.status === 'not_found') return failure('NOT_FOUND');
  if (result.status === 'choices') return failure('NOT_FOUND');
  const release = releaseFromResolved(result, fallbackUrl);
  if (!release) return failure('NOT_FOUND');
  return { ok: true, value: release };
}

/**
 * Smart-link resolver owned by music-resolver (JOV-7323 ladder).
 * Does not invent create semantics; only adapts resolution for createSmartLink.
 */
export function createSmartLinkResolver(): SmartLinkResolver {
  // Search and its exact-match follow-up share one budget. Reserve the
  // rest of the 30s route for identity, quota checks and persistence.
  const expiresAt = Date.now() + 20_000;
  async function resolve(
    query: SmartLinkCreationQuery
  ): Promise<SmartLinkCreationResult> {
    const remaining = expiresAt - Date.now();
    const failure = { status: 'upstream_failure', retryable: true } as const;
    if (remaining <= 0) return failure;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<typeof failure>(finish => {
      timer = setTimeout(() => {
        finish(failure);
        controller.abort();
      }, remaining);
    });
    try {
      return await Promise.race([
        resolveSmartLinkCreation(query, undefined, controller.signal),
        deadline,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async resolveTrackUrl(url) {
      return mapResolved(await resolve({ source: 'track_url', url }), url);
    },
    async resolveIsrc(isrc) {
      return mapResolved(await resolve({ source: 'isrc', isrc }));
    },
    async resolveAlbumUrl(url) {
      return mapResolved(await resolve({ source: 'album_url', url }), url);
    },
    async resolveAlbumUpc(upc) {
      return mapResolved(await resolve({ source: 'album_upc', upc }));
    },
    async searchTracks(query) {
      const split = splitArtistTitle(query);
      const result = await resolve(
        split
          ? { source: 'track_query', artist: split.artist, title: split.title }
          : { source: 'track_text', text: query.trim() }
      );
      if (result.status === 'upstream_failure')
        return failure('UPSTREAM_FAILURE');
      if (result.status === 'unsupported') return failure('UNSUPPORTED_INPUT');
      if (result.status === 'not_found') return { ok: true, value: [] };
      if (result.status === 'choices') {
        return { ok: true, value: candidatesFromChoices(result) };
      }
      const release = releaseFromResolved(result);
      const primary = release?.providers[0];
      if (!primary || !release) return { ok: true, value: [] };
      return {
        ok: true,
        value: [
          {
            id: primary.url,
            name: result.title ?? split?.title ?? query.trim(),
            artist: result.artist ?? split?.artist ?? null,
            url: primary.url,
            artworkUrl: null,
            release,
          } satisfies TrackSearchHit,
        ],
      };
    },
    async resolveArtist(query) {
      const source = providerKeyForUrl(query)?.startsWith('artist:')
        ? ({ source: 'artist_url', url: query } as const)
        : /^https?:\/\//i.test(query.trim())
          ? ({ source: 'artist_url', url: query } as const)
          : ({ source: 'artist', name: query } as const);
      const result = await resolve(source);
      if (result.status === 'upstream_failure')
        return failure('UPSTREAM_FAILURE');
      if (result.status === 'unsupported') return failure('UNSUPPORTED_INPUT');
      if (result.status === 'not_found') return failure('NOT_FOUND');
      if (result.status === 'choices') {
        return {
          ok: true,
          value: {
            status: 'choices',
            candidates: candidatesFromChoices(result),
          },
        };
      }
      const release = releaseFromResolved(
        result,
        source.source === 'artist_url' ? source.url : undefined
      );
      if (!release) return failure('NOT_FOUND');
      return {
        ok: true,
        value: { status: 'resolved', release },
      };
    },
  };
}
