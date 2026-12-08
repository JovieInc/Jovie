'use server';

import * as Sentry from '@sentry/nextjs';
import { db } from '@/lib/db';
import { getBoundAppleMusicArtistId } from '@/lib/dsp-enrichment/apple-music-target';
import {
  getArtistAlbums,
  isAppleMusicAvailable,
} from '@/lib/dsp-enrichment/providers/apple-music';
import {
  browseMusicBrainzCatalog,
  isMusicBrainzId,
} from '@/lib/dsp-enrichment/providers/musicbrainz';
import { getDashboardDataEssential } from '../actions/dashboard-data';

const RELEASE_LIMIT = 25;

interface Release {
  id: string;
  title: string;
  releaseDate?: string;
}

type ProviderResult =
  | { status: 'disconnected' | 'unavailable' }
  | { status: 'loaded'; releases: readonly Release[]; limited: boolean };

export type CatalogScanResult =
  | { status: 'profile-changed' }
  | {
      status: 'scanned';
      appleMusic: ProviderResult;
      musicBrainz: ProviderResult;
    };

async function readProvider(
  provider: string,
  artistId: string | null,
  load: (artistId: string) => Promise<ProviderResult>
): Promise<ProviderResult> {
  if (!artistId) return { status: 'disconnected' };

  try {
    return await Sentry.startSpan({ op: 'catalog.scan', name: provider }, () =>
      load(artistId)
    );
  } catch (error) {
    Sentry.captureException(error, {
      tags: { provider, feature: 'catalog-scan' },
    });
    return { status: 'unavailable' };
  }
}

export async function scanCatalog(
  profileId: string
): Promise<CatalogScanResult> {
  const { selectedProfile } = await getDashboardDataEssential();
  if (!selectedProfile || selectedProfile.id !== profileId) {
    return { status: 'profile-changed' };
  }

  const { musicbrainzId } = selectedProfile;
  const appleMusicId = await getBoundAppleMusicArtistId(db, selectedProfile.id);
  const [appleMusic, musicBrainz] = await Promise.all([
    readProvider('apple_music', appleMusicId, async artistId => {
      if (!isAppleMusicAvailable()) return { status: 'unavailable' };

      const albums = await getArtistAlbums(
        artistId,
        { signal: AbortSignal.timeout(10_000) },
        RELEASE_LIMIT
      );
      return {
        status: 'loaded',
        releases: albums.map(({ id, attributes }) => ({
          id,
          title: attributes.name,
          releaseDate: attributes.releaseDate,
        })),
        limited: albums.length >= RELEASE_LIMIT,
      };
    }),
    readProvider(
      'musicbrainz',
      musicbrainzId && isMusicBrainzId(musicbrainzId) ? musicbrainzId : null,
      async mbid => {
        const catalog = await browseMusicBrainzCatalog({
          entity: 'release-group',
          by: 'artist',
          mbid,
          maxPages: 1,
          pageSize: RELEASE_LIMIT,
          signal: AbortSignal.timeout(10_000),
        });
        return {
          status: 'loaded',
          releases: catalog.items.map(item => ({
            id: item.id,
            title: item.title,
            releaseDate: item['first-release-date'] ?? undefined,
          })),
          limited: !catalog.complete,
        };
      }
    ),
  ]);

  return { status: 'scanned', appleMusic, musicBrainz };
}
