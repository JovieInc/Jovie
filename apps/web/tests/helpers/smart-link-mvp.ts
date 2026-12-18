import { FREE_LINKS_PER_MONTH } from '@/lib/smart-link-mvp/contract';
import { providerKeysForLink } from '@/lib/smart-link-mvp/parse-input';
import type {
  CanonicalRelease,
  LinkActor,
  NewStoredLink,
  ResolvedRelease,
  SmartLinkResolver,
  SmartLinkStore,
} from '@/lib/smart-link-mvp/types';

export const ORIGIN = 'https://jov.ie';
export const TRACK = 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r';

export function release(
  overrides: Partial<ResolvedRelease> = {}
): ResolvedRelease {
  return {
    title: 'Creep',
    artist: 'Radiohead',
    artworkUrl: null,
    isrc: 'GBAYE9200070',
    upc: null,
    providerKey: 'spotify:70LcF31zb1H0PyJoS1Sx1r',
    providers: [
      {
        key: 'spotify',
        label: 'Spotify',
        url: TRACK,
      },
    ],
    ...overrides,
  };
}

export function memory() {
  const rows: NewStoredLink[] = [];
  let canonical: CanonicalRelease | null = null;
  const used = (hash: string, month: Date) =>
    rows.filter(
      row =>
        row.anonymousSubjectHash === hash &&
        row.anonymousMonth?.getTime() === month.getTime()
    ).length;
  const store: SmartLinkStore = {
    async findByIsrc(isrc) {
      return rows.find(row => row.isrc === isrc) ?? null;
    },
    async findByUpc(upc) {
      return rows.find(row => row.upc === upc) ?? null;
    },
    async findByProviderKeys(keys) {
      return (
        rows.find(
          row => row.providerKey !== null && keys.includes(row.providerKey)
        ) ??
        rows.find(row =>
          providerKeysForLink(row).some(key => keys.includes(key))
        ) ??
        null
      );
    },
    async findCanonical() {
      return canonical;
    },
    async countAnonymousInMonth(subjectHash, month) {
      return used(subjectHash, month);
    },
    async insertWithQuota(row) {
      if (
        rows.some(
          existing =>
            existing.code === row.code ||
            (row.isrc !== null && existing.isrc === row.isrc) ||
            (row.providerKey !== null &&
              existing.providerKey === row.providerKey)
        )
      ) {
        return 'conflict';
      }
      if (row.anonymousSubjectHash) {
        if (!row.anonymousMonth) throw new Error('Missing quota month');
        if (
          used(row.anonymousSubjectHash, row.anonymousMonth) >=
          FREE_LINKS_PER_MONTH
        )
          return 'conflict';
      }
      rows.push(row);
      return row;
    },
  };
  return {
    store,
    rows,
    setCanonical(value: CanonicalRelease | null) {
      canonical = value;
    },
  };
}

export function resolver(calls: { n: number }): SmartLinkResolver {
  return {
    async resolveTrackUrl() {
      calls.n += 1;
      return { ok: true, value: release() };
    },
    async resolveIsrc() {
      calls.n += 1;
      return { ok: true, value: release() };
    },
    async resolveAlbumUrl() {
      calls.n += 1;
      return { ok: true, value: release() };
    },
    async resolveAlbumUpc() {
      calls.n += 1;
      return { ok: true, value: release() };
    },
    async searchTracks() {
      calls.n += 1;
      return { ok: true, value: [] };
    },
    async resolveArtist() {
      calls.n += 1;
      return {
        ok: true,
        value: {
          status: 'choices',
          candidates: [
            {
              id: 'artist:spotify:4Z8W4fKeB5YxbusRsdQVPb',
              name: 'Radiohead',
              artist: null,
              url: 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb',
              artworkUrl: null,
            },
          ],
        },
      };
    },
  };
}

export const anonymous: LinkActor = {
  userId: null,
  anonymousSubjectHash: 'abc123',
};
