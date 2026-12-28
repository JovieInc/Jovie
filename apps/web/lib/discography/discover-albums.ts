import type { DiscoveryResult } from './discovery';
import type { DiscoveryTrack } from './discovery-tracks';
import { discoverEdition } from './edition';
import { type ReleaseWithProviders, upsertProviderLink } from './queries';
export async function discoverAlbums(
  release: ReleaseWithProviders,
  tracks: DiscoveryTrack[],
  existing: string[],
  storefront: string
): Promise<DiscoveryResult> {
  const discovered: DiscoveryResult['discovered'] = [];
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
  return {
    releaseId: release.id,
    discovered,
    recordings: [],
    recordingCandidates: [],
    previewsBackfilled: 0,
    errors: [],
    releaseEditionUnverified: ['apple_music', 'deezer'].some(
      provider =>
        !existing.includes(provider) &&
        !discovered.some(link => link.provider === provider)
    ),
  };
}
