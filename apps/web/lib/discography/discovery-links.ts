/**
 * Persist discovered provider links, and the free MusicBrainz source for
 * services beyond Apple Music and Deezer.
 */

import { lookupMusicBrainzRecordingUrlRels } from '@/lib/dsp-enrichment/providers/musicbrainz';
import { linksFromRelations } from '@/lib/music-resolver/in-house-sources';
import type { DiscoveryResult } from './discovery';
import { upsertProviderLink } from './queries';

/**
 * Save a discovered provider link and record it in the result.
 */
export async function saveDiscoveredLink(opts: {
  releaseId: string;
  providerId: string;
  url: string;
  externalId: string | null;
  source: string;
  isrc: string;
  result: DiscoveryResult;
  extraMetadata?: Record<string, unknown>;
}): Promise<void> {
  const {
    releaseId,
    providerId,
    url,
    externalId,
    source,
    isrc,
    result,
    extraMetadata,
  } = opts;
  if (result.releaseEditionUnverified) {
    result.recordingCandidates.push({
      provider: providerId,
      url,
      quality: 'canonical',
    });
    return;
  }
  await upsertProviderLink({
    releaseId,
    providerId,
    url,
    externalId,
    sourceType: 'ingested',
    metadata: {
      discoveredFrom: source,
      discoveredAt: new Date().toISOString(),
      isrc,
      ...extraMetadata,
    },
  });

  result.discovered.push({ provider: providerId, url, quality: 'canonical' });
}

/**
 * Save streaming links MusicBrainz lists on the one recording that owns the
 * ISRC. A provider with two different URLs on that recording is ambiguous and
 * is skipped, as is any provider already linked or found earlier in this run.
 */
export async function discoverMusicBrainzRecordingLinks(opts: {
  releaseId: string;
  isrc: string;
  existingSet: ReadonlySet<string>;
  result: DiscoveryResult;
}): Promise<void> {
  const { releaseId, isrc, existingSet, result } = opts;
  let links: ReturnType<typeof linksFromRelations>;
  try {
    links = linksFromRelations(
      await lookupMusicBrainzRecordingUrlRels(isrc, undefined, true)
    );
  } catch (error) {
    result.errors.push(
      `MusicBrainz lookup failed: ${error instanceof Error ? error.message : 'Unknown error'}`
    );
    return;
  }
  const urlsByProvider = new Map<string, Set<string>>();
  for (const link of links) {
    const urls = urlsByProvider.get(link.provider) ?? new Set<string>();
    urls.add(link.url);
    urlsByProvider.set(link.provider, urls);
  }
  for (const [providerId, urls] of urlsByProvider) {
    const [url] = [...urls];
    if (urls.size !== 1 || !url || existingSet.has(providerId)) continue;
    if (
      [...result.discovered, ...result.recordingCandidates].some(
        link => link.provider === providerId
      )
    )
      continue;
    await saveDiscoveredLink({
      releaseId,
      providerId,
      url,
      externalId: null,
      source: 'musicbrainz_url_rel',
      isrc,
      result,
    });
  }
}
