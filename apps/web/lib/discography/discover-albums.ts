import { db } from '@/lib/db';
import { providerLinks } from '@/lib/db/schema/content';
import {
  lookupMusicBrainzRecordingUrlRels,
  lookupMusicBrainzReleaseByBarcode,
} from '@/lib/dsp-enrichment/providers/musicbrainz';
import {
  MUSICBRAINZ_URL_REL_BUDGET_MS,
  musicBrainzBudget,
} from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import { catalogLinksFromRelations } from '@/lib/music-resolver/catalog-relations';
import type { DiscoveryResult } from './discovery';
import type { DiscoveryTrack } from './discovery-tracks';
import { discoverEdition } from './edition';
import { type ReleaseWithProviders, upsertProviderLink } from './queries';
export async function discoverAlbums(
  release: ReleaseWithProviders,
  tracks: DiscoveryTrack[],
  existing: string[],
  storefront: string,
  recordings: DiscoveryTrack[] = []
): Promise<DiscoveryResult> {
  const discovered: DiscoveryResult['discovered'] = [];
  const errors: string[] = [];
  await discoverEdition(
    {
      upc: release.upc,
      totalTracks: release.totalTracks,
      isrcs: tracks.map(track => track.isrc),
      storefront,
    },
    existing,
    async ({ providerId, url, externalId, source }) => {
      await upsertProviderLink({
        releaseId: release.id,
        providerId,
        url,
        externalId,
        sourceType: 'ingested',
        metadata: {
          discoveredFrom: source,
          discoveredAt: new Date().toISOString(),
        },
      });
      discovered.push({ provider: providerId, url, quality: 'canonical' });
    }
  );
  if (release.upc && /^\d{12,14}$/.test(release.upc)) {
    const album = await lookupMusicBrainzReleaseByBarcode(
      release.upc,
      musicBrainzBudget()
    ).catch(() => {
      errors.push('MusicBrainz release not checked');
      return null;
    });
    if (
      album?.barcode === release.upc &&
      album.artist &&
      (!release.artistNames?.length ||
        release.artistNames.some(
          artist =>
            artist.trim().toLowerCase() === album.artist?.trim().toLowerCase()
        )) &&
      album.title.trim().toLowerCase() === release.title.trim().toLowerCase()
    ) {
      for (const { provider, url } of catalogLinksFromRelations(
        album.relations,
        'album'
      )) {
        if (
          existing.includes(provider) ||
          discovered.some(link => link.provider === provider)
        )
          continue;
        await upsertProviderLink({
          releaseId: release.id,
          providerId: provider,
          url,
          externalId: null,
          sourceType: 'ingested',
          metadata: {
            discoveredFrom: 'musicbrainz_url_rel',
            discoveredAt: new Date().toISOString(),
            upc: release.upc,
          },
        });
        discovered.push({ provider, url, quality: 'canonical' });
      }
    }
  }
  const budget = musicBrainzBudget(undefined, MUSICBRAINZ_URL_REL_BUDGET_MS);
  for (const track of recordings) {
    if (budget.aborted) {
      errors.push('MusicBrainz recording budget exhausted');
      break;
    }
    const isrc = track.isrc?.trim().toUpperCase();
    if (!isrc) continue;
    const relations = await lookupMusicBrainzRecordingUrlRels(
      isrc,
      budget,
      true
    ).catch(() => {
      errors.push('MusicBrainz recording not checked');
      return [];
    });
    const destinations = catalogLinksFromRelations(relations, 'track');
    if (!destinations.length) continue;
    const owner =
      track.lyricsTarget.kind === 'recording'
        ? { ownerType: 'release_track' as const, releaseTrackId: track.id }
        : { ownerType: 'track' as const, trackId: track.id };
    await db
      .insert(providerLinks)
      .values(
        destinations.map(({ provider, url }) => ({
          ...owner,
          providerId: provider,
          url,
          sourceType: 'ingested' as const,
          metadata: {
            discoveredFrom: 'musicbrainz_url_rel',
            isrc,
            discoveredAt: new Date().toISOString(),
          },
        }))
      )
      .onConflictDoNothing();
  }
  return {
    releaseId: release.id,
    discovered,
    recordings: [],
    recordingCandidates: [],
    previewsBackfilled: 0,
    errors,
    releaseEditionUnverified: ['apple_music', 'deezer'].some(
      provider =>
        !existing.includes(provider) &&
        !discovered.some(link => link.provider === provider)
    ),
  };
}
