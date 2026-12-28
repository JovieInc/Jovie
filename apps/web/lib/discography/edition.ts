import {
  bulkLookupByIsrc,
  getAlbum,
  isAppleMusicAvailable,
  lookupByUpc,
  MAX_ISRC_BATCH_SIZE,
} from '@/lib/dsp-enrichment/providers/apple-music';
import { sameUpc } from '@/lib/music-resolver/catalog-names';
import { deezerAlbumsByUpc } from '@/lib/music-resolver/catalog-upc-sources';
import {
  classifyDeezerError,
  createProviderHealth,
  providerValue,
} from '@/lib/music-resolver/provider-outcome';
import { readGuardedProviderJson } from '@/lib/music-resolver/provider-read';
import { providerRecord } from '@/lib/music-resolver/provider-response';
import { appleMusicLookupLimiter } from '@/lib/rate-limit/provider-egress-limiters';
import { lookupDeezerByIsrcOutcome } from './provider-isrc-lookups';

export interface Edition {
  upc: string | null;
  totalTracks: number;
  isrcs: readonly (string | null)[];
  storefront: string;
}
export interface AlbumProof {
  providerId: 'apple_music' | 'deezer';
  externalId: string;
  url: string;
  source: 'upc_exact' | 'all_isrcs';
}

async function appleBudget() {
  const budget = await appleMusicLookupLimiter.limit(
    'music-resolver:apple-music'
  );
  if (!budget.success && !budget.degraded && !budget.unavailable)
    throw new Error('Apple lookup deferred');
}

async function apple(
  { upc, totalTracks, storefront }: Edition,
  ids: string[]
): Promise<AlbumProof | null> {
  if (!isAppleMusicAvailable()) return null;
  const options = { storefront };
  if (upc) {
    await appleBudget();
    const album = await lookupByUpc(upc, options);
    if (
      album?.type === 'albums' &&
      sameUpc(album.attributes.upc ?? null, upc) &&
      /^\d+$/.test(album.id)
    ) {
      if (
        album.attributes.isCompilation ||
        album.attributes.trackCount !== totalTracks
      )
        return null;
      return {
        providerId: 'apple_music',
        externalId: album.id,
        url: `https://music.apple.com/${storefront}/album/${album.id}`,
        source: 'upc_exact',
      };
    }
  }
  let id: string | undefined;
  for (let start = 0; start < ids.length; start += MAX_ISRC_BATCH_SIZE) {
    const batch = ids.slice(start, start + MAX_ISRC_BATCH_SIZE);
    await appleBudget();
    const matches = await bulkLookupByIsrc(batch, options);
    for (const isrc of batch) {
      const song = matches.get(isrc);
      const albums = song?.relationships?.albums?.data;
      if (
        song?.attributes.isrc?.toUpperCase() !== isrc ||
        albums?.length !== 1 ||
        albums[0].type !== 'albums'
      )
        return null;
      id ??= albums[0].id;
      if (id !== albums[0].id) return null;
    }
  }
  if (!id || !/^\d+$/.test(id)) return null;
  await appleBudget();
  const album = await getAlbum(id, options);
  if (
    album?.id !== id ||
    album.type !== 'albums' ||
    album.attributes.trackCount !== totalTracks ||
    album.attributes.isCompilation
  )
    return null;
  return {
    providerId: 'apple_music',
    externalId: id,
    url: `https://music.apple.com/${storefront}/album/${id}`,
    source: 'all_isrcs',
  };
}

async function deezer(
  { upc, totalTracks }: Edition,
  ids: string[]
): Promise<AlbumProof | null> {
  if (upc) {
    const health = createProviderHealth();
    const albums = await deezerAlbumsByUpc(upc, undefined, health);
    if (health.degraded()) throw new Error('Deezer lookup deferred');
    const [album] = albums;
    const id = album?.url.match(
      /^https:\/\/www\.deezer\.com\/album\/(\d+)$/
    )?.[1];
    if (albums.length === 1 && id && sameUpc(album.upc, upc)) {
      if (
        album.isCompilation ||
        (album.trackCount != null && album.trackCount !== totalTracks)
      )
        return null;
      return {
        providerId: 'deezer',
        externalId: id,
        url: album.url,
        source: 'upc_exact',
      };
    }
  }
  let id: string | undefined;
  for (const isrc of ids) {
    const outcome = await lookupDeezerByIsrcOutcome(isrc);
    if (outcome.status === 'not_found') return null;
    if (outcome.status !== 'ok')
      throw new Error('Deezer recording lookup deferred');
    const track = outcome.value;
    if (track.isrc !== isrc || !track.albumId) return null;
    id ??= track.albumId;
    if (id !== track.albumId) return null;
  }
  if (!id || !/^\d+$/.test(id)) return null;
  const outcome = await readGuardedProviderJson({
    provider: 'deezer',
    url: `https://api.deezer.com/album/${id}`,
    classify: classifyDeezerError,
  });
  if (outcome.status !== 'ok' && outcome.status !== 'not_found')
    throw new Error('Deezer album lookup deferred');
  const row = providerRecord(providerValue(outcome));
  if (
    row?.type !== 'album' ||
    String(row.id) !== id ||
    row.nb_tracks !== totalTracks ||
    row.record_type === 'compile' ||
    row.record_type === 'compilation'
  )
    return null;
  return {
    providerId: 'deezer',
    externalId: id,
    url: `https://www.deezer.com/album/${id}`,
    source: 'all_isrcs',
  };
}

// A missing or repeated recording cannot prove every position. Each provider
// must supply its own proof. Keep successful writes if the other needs retry.
export async function discoverEdition(
  input: Edition,
  existing: readonly string[],
  publish: (proof: AlbumProof) => Promise<void>
) {
  const ids = input.isrcs.map(id => id?.trim().toUpperCase() ?? '');
  const complete =
    ids.length === input.totalTracks &&
    new Set(ids).size === input.totalTracks &&
    ids.every(id => /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(id));
  const edition = {
    ...input,
    upc: input.upc && /^\d{12,14}$/.test(input.upc) ? input.upc : null,
  };
  const results = await Promise.allSettled(
    (['apple_music', 'deezer'] as const).map(async provider => {
      if (existing.includes(provider)) return;
      const proof = await (provider === 'apple_music' ? apple : deezer)(
        edition,
        complete ? ids : []
      );
      if (proof) await publish(proof);
    })
  );
  for (const result of results)
    if (result.status === 'rejected') throw result.reason;
}
