import { randomBytes } from 'node:crypto';
import {
  FREE_LINKS_PER_MONTH,
  JOVIE_PLANS_PATH,
  type LinkCandidate,
  type LinkResult,
} from './contract';
import { queryNamesRecording } from './match';
import {
  parseLinkQuery,
  providerKeyForUrl,
  providerKeysForLink,
} from './parse-input';
import type {
  CanonicalRelease,
  CreateLinkInput,
  LinkIdentity,
  ResolvedRelease,
  ResolveResult,
  SmartLinkStore,
  StoredLink,
  TrackSearchHit,
} from './types';

const CODE_ALPHABET = 'abcdefghijkmnopqrstuvwxyz23456789';

export function allocateLinkCode(): string {
  const bytes = randomBytes(8);
  let code = '';
  for (const byte of bytes) {
    code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return code;
}

function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function plansUrl(origin: string): string {
  return new URL(JOVIE_PLANS_PATH, origin).toString();
}

function failure(
  code: NonNullable<LinkResult['code']>,
  origin: string
): LinkResult {
  if (code === 'LIMIT_REACHED') {
    return { status: 'error', code, plansUrl: plansUrl(origin) };
  }
  if (code === 'NOT_FOUND') return { status: 'not_found', code };
  return { status: 'error', code };
}

/** The durable resolver URL for a stored link. */
export function resolverUrl(code: string, origin: string): string {
  return new URL(`/l/${code}`, origin).toString();
}

function fromStored(
  link: StoredLink,
  origin: string,
  status: 'created' | 'existing'
): LinkResult {
  const shortUrl = resolverUrl(link.code, origin);
  return {
    status,
    code: link.code,
    shortUrl,
    pageUrl: shortUrl,
    title: link.title,
    artist: link.artistName,
    artworkUrl: link.artworkUrl,
    providers: [...link.providers],
    claimUrl: new URL(`/l/${link.code}/claim`, origin).toString(),
    claimed: false,
  };
}

/**
 * A claimed page findCanonical returned, which the public reader already
 * served as this exact recording with a playable provider. That verified page
 * is the stable alias in shortUrl; no unclaimed /l/ link is minted for it.
 */
function fromCanonical(canonical: CanonicalRelease): LinkResult {
  return {
    status: 'existing',
    shortUrl: canonical.pageUrl,
    pageUrl: canonical.pageUrl,
    title: canonical.title,
    artist: canonical.artist,
    artworkUrl: canonical.artworkUrl,
    providers: [...canonical.providers],
    claimUrl: null,
    claimed: true,
  };
}

/** Only wire fields go out; a search hit's resolved release stays server-side. */
function choices(candidates: readonly LinkCandidate[]): LinkResult {
  return {
    status: 'needs_choice',
    candidates: candidates.map(({ id, name, artist, url, artworkUrl }) => ({
      id,
      name,
      artist,
      url,
      artworkUrl,
    })),
  };
}

async function findExisting(
  store: SmartLinkStore,
  input: LinkIdentity
): Promise<StoredLink | null> {
  if (input.isrc) {
    const byIsrc = await store.findByIsrc(input.isrc);
    if (byIsrc) return byIsrc;
  }
  if (input.providerKeys?.length) {
    const byProvider = await store.findByProviderKeys(input.providerKeys);
    if (byProvider) return byProvider;
  }
  if (input.upc) return store.findByUpc(input.upc);
  return null;
}

/** A UPC names a whole album, so only album links answer to it. */
function isAlbumKey(providerKey: string | null): boolean {
  return providerKey?.startsWith('album:') ?? false;
}

function identityOf(link: StoredLink | ResolvedRelease): LinkIdentity {
  return {
    isrc: link.isrc,
    upc: isAlbumKey(link.providerKey) ? link.upc : null,
    providerKeys: providerKeysForLink(link),
  };
}

/**
 * One recording, one link. A claimed page wins over every unclaimed link,
 * including one stored before the artist claimed the release.
 */
async function reuseOrCanonical(
  store: SmartLinkStore,
  origin: string,
  input: LinkIdentity
): Promise<LinkResult | null> {
  const canonical = await store.findCanonical(input);
  if (canonical) return fromCanonical(canonical);
  const existing = await findExisting(store, input);
  if (!existing) return null;
  const claimed = await store.findCanonical(identityOf(existing));
  return claimed
    ? fromCanonical(claimed)
    : fromStored(existing, origin, 'existing');
}

async function persist(
  input: CreateLinkInput,
  release: ResolvedRelease,
  query: string,
  kind: 'track' | 'artist'
): Promise<LinkResult> {
  const providerKey = release.providerKey;
  const identity = identityOf(release);
  const reused = await reuseOrCanonical(input.store, input.origin, identity);
  if (reused) return reused;
  if (release.providers.length === 0) return failure('NOT_FOUND', input.origin);

  const createdAt = new Date(input.now ?? Date.now());
  const anonymousHash = input.actor.userId
    ? null
    : input.actor.anonymousSubjectHash;
  if (!input.actor.userId && !anonymousHash) {
    return failure('UPSTREAM_FAILURE', input.origin);
  }
  const anonymousMonth = anonymousHash ? monthStart(createdAt) : null;

  const allocate = input.allocateCode ?? allocateLinkCode;
  for (let attempt = 0; attempt < 5; attempt++) {
    const inserted = await input.store.insertWithQuota({
      code: allocate(),
      query,
      kind,
      title: release.title,
      artistName: release.artist,
      artworkUrl: release.artworkUrl,
      providers: release.providers,
      isrc: release.isrc,
      upc: release.upc,
      providerKey,
      createdByUserId: input.actor.userId,
      anonymousSubjectHash: anonymousHash,
      createdAt,
      anonymousMonth,
    });
    if (inserted !== 'conflict') {
      return fromStored(inserted, input.origin, 'created');
    }
    const again = await reuseOrCanonical(input.store, input.origin, identity);
    if (again) return again;
    if (anonymousHash && anonymousMonth) {
      const used = await input.store.countAnonymousInMonth(
        anonymousHash,
        anonymousMonth
      );
      if (used >= FREE_LINKS_PER_MONTH) {
        return failure('LIMIT_REACHED', input.origin);
      }
    }
  }
  return failure('UPSTREAM_FAILURE', input.origin);
}

function providerKeyFromRelease(
  release: ResolvedRelease,
  fallback: string | null
) {
  return (
    release.providerKey ??
    fallback ??
    providerKeyForUrl(release.providers[0]?.url ?? '') ??
    null
  );
}

/**
 * One input, one Jovie link. Repeats return the stored link and do not
 * call the resolver again. Anonymous callers share a monthly cap. A resolved
 * Jovie session is recorded as the creator and is still unclaimed: opening
 * claimUrl does not create an account or prove the person is the artist.
 */
export async function createSmartLink(
  input: CreateLinkInput
): Promise<LinkResult> {
  const parsed = parseLinkQuery(input.query, input.kind);
  if (parsed.kind === 'invalid') {
    return failure(parsed.code, input.origin);
  }

  if (parsed.kind === 'track' && parsed.source !== 'text') {
    const reused = await reuseOrCanonical(input.store, input.origin, {
      isrc: parsed.source === 'isrc' ? parsed.isrc : null,
      providerKeys:
        parsed.source === 'url' && parsed.providerKey
          ? [parsed.providerKey]
          : [],
    });
    if (reused) return reused;
  }

  if (parsed.kind === 'album') {
    const reused = await reuseOrCanonical(
      input.store,
      input.origin,
      parsed.source === 'url'
        ? { providerKeys: [parsed.providerKey] }
        : { upc: parsed.upc }
    );
    if (reused) return reused;
  }

  if (parsed.kind === 'artist' && parsed.source === 'url') {
    const providerKey = providerKeyForUrl(parsed.url);
    if (providerKey) {
      const reused = await reuseOrCanonical(input.store, input.origin, {
        providerKeys: [providerKey],
      });
      if (reused) return reused;
    }
  }

  if (parsed.kind === 'album') {
    const resolved =
      parsed.source === 'url'
        ? await input.resolver.resolveAlbumUrl(parsed.url)
        : await input.resolver.resolveAlbumUpc(parsed.upc);
    if (!resolved.ok) return failure(resolved.code, input.origin);
    return persist(
      input,
      {
        ...resolved.value,
        providerKey: providerKeyFromRelease(
          resolved.value,
          parsed.source === 'url' ? parsed.providerKey : null
        ),
      },
      input.query.trim(),
      'track'
    );
  }

  if (parsed.kind === 'artist') {
    // A bare name that is no artist is most often a song: "title artist".
    // Search both at once so a slow artist lookup never delays the song.
    const bareName =
      parsed.source === 'text' && input.kind === undefined
        ? parsed.query
        : null;
    const [resolved, songs] = await Promise.all([
      input.resolver.resolveArtist(
        parsed.source === 'url' ? parsed.url : parsed.query
      ),
      bareName === null ? null : input.resolver.searchTracks(bareName),
    ]);
    if (
      !resolved.ok &&
      bareName !== null &&
      songs &&
      ((songs.ok && songs.value.length > 0) || resolved.code === 'NOT_FOUND')
    )
      return fromTrackSearch(input, bareName, songs);
    if (!resolved.ok) return failure(resolved.code, input.origin);
    if (resolved.value.status === 'choices')
      return choices(resolved.value.candidates);
    return persist(
      input,
      {
        ...resolved.value.release,
        providerKey: providerKeyFromRelease(
          resolved.value.release,
          parsed.source === 'url' ? providerKeyForUrl(parsed.url) : null
        ),
      },
      input.query.trim(),
      'artist'
    );
  }

  if (parsed.source === 'url') {
    const resolved = await input.resolver.resolveTrackUrl(parsed.url);
    if (!resolved.ok) return failure(resolved.code, input.origin);
    return persist(
      input,
      {
        ...resolved.value,
        providerKey: providerKeyFromRelease(resolved.value, parsed.providerKey),
      },
      input.query.trim(),
      'track'
    );
  }

  if (parsed.source === 'isrc') {
    const resolved = await input.resolver.resolveIsrc(parsed.isrc);
    if (!resolved.ok) return failure(resolved.code, input.origin);
    return persist(
      input,
      {
        ...resolved.value,
        isrc: resolved.value.isrc ?? parsed.isrc,
        providerKey: providerKeyFromRelease(resolved.value, null),
      },
      input.query.trim(),
      'track'
    );
  }

  return createFromTrackSearch(input, parsed.query);
}

async function createFromTrackSearch(
  input: CreateLinkInput,
  query: string
): Promise<LinkResult> {
  return fromTrackSearch(
    input,
    query,
    await input.resolver.searchTracks(query)
  );
}

async function fromTrackSearch(
  input: CreateLinkInput,
  query: string,
  found: ResolveResult<readonly TrackSearchHit[]>
): Promise<LinkResult> {
  if (!found.ok) return failure(found.code, input.origin);
  if (found.value.length === 0) return failure('NOT_FOUND', input.origin);
  const only = found.value[0];
  const exactMatch =
    found.value.length === 1 &&
    Boolean(only?.url) &&
    queryNamesRecording(query, {
      artist: only?.artist ?? '',
      title: only?.name ?? '',
    });
  if ((!input.kind && !query.includes(' - ')) || !exactMatch || !only?.url) {
    return choices(found.value);
  }
  // The search already resolved this recording: keep its ISRC and providers
  // so it reuses the recording's link instead of making an Apple-only twin.
  const resolved = only.release
    ? { ok: true as const, value: only.release }
    : await input.resolver.resolveTrackUrl(only.url);
  if (!resolved.ok) return failure(resolved.code, input.origin);
  return persist(
    input,
    {
      ...resolved.value,
      title: resolved.value.title ?? only.name,
      artist: resolved.value.artist ?? only.artist,
      providerKey: providerKeyFromRelease(
        resolved.value,
        providerKeyForUrl(only.url)
      ),
    },
    input.query.trim(),
    'track'
  );
}
