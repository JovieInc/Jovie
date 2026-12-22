import 'server-only';

import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import {
  resolveSmartLinkCreation as resolveCreation,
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

/**
 * Each catalog resolution gets this long, so a bare name (artist lookup and
 * song search side by side) answers well inside the route's maxDuration.
 */
export const RESOLVE_BUDGET_MS = 15_000;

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
 * Every call is bounded by `budgetMs` and the caller's `signal`.
 */
export function createSmartLinkResolver(
  options: { readonly signal?: AbortSignal; readonly budgetMs?: number } = {}
): SmartLinkResolver {
  const budgetMs = options.budgetMs ?? RESOLVE_BUDGET_MS;
  const resolveSmartLinkCreation = (query: SmartLinkCreationQuery) => {
    const budget = AbortSignal.timeout(budgetMs);
    return resolveCreation(
      query,
      undefined,
      options.signal ? AbortSignal.any([options.signal, budget]) : budget
    );
  };
  return {
    async resolveTrackUrl(url) {
      return mapResolved(
        await resolveSmartLinkCreation({ source: 'track_url', url }),
        url
      );
    },
    async resolveIsrc(isrc) {
      return mapResolved(
        await resolveSmartLinkCreation({ source: 'isrc', isrc })
      );
    },
    async resolveAlbumUrl(url) {
      return mapResolved(
        await resolveSmartLinkCreation({ source: 'album_url', url }),
        url
      );
    },
    async resolveAlbumUpc(upc) {
      return mapResolved(
        await resolveSmartLinkCreation({ source: 'album_upc', upc })
      );
    },
    async searchTracks(query) {
      const split = splitArtistTitle(query);
      const result = await resolveSmartLinkCreation(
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
      if (!release || !primary) return { ok: true, value: [] };
      const hit: TrackSearchHit = {
        id: primary.url,
        name: result.title ?? split?.title ?? query.trim(),
        artist: result.artist ?? split?.artist ?? null,
        url: primary.url,
        artworkUrl: null,
        release,
      };
      return { ok: true, value: [hit] };
    },
    async resolveArtist(query) {
      const source = providerKeyForUrl(query)?.startsWith('artist:')
        ? ({ source: 'artist_url', url: query } as const)
        : /^https?:\/\//i.test(query.trim())
          ? ({ source: 'artist_url', url: query } as const)
          : ({ source: 'artist', name: query } as const);
      const result = await resolveSmartLinkCreation(source);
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
