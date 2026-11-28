import { logger } from '@/lib/utils/logger';
import { assessMerchPhrase, recommendMerchSource } from './phrase-wearability';
import { getMerchSourceCandidates } from './source-candidates';

interface MerchArtistProfile {
  readonly username: string;
  readonly displayName: string | null;
}

export function artistName(profile: MerchArtistProfile): string {
  return profile.displayName?.trim() || profile.username;
}

/**
 * The phrase the instant shirts print. A requested phrase (a release title
 * from autopilot) is used when it can stand alone on a shirt; otherwise the
 * strongest wearable phrase in the artist's catalog. Null prints the name
 * alone, which beats printing a phrase nobody would wear.
 */
export async function resolveMerchPrintPhrase(
  params: { readonly profileId: string; readonly phrase?: string | null },
  profile: MerchArtistProfile
): Promise<string | null> {
  const requested = params.phrase?.trim();
  const name = artistName(profile);
  if (
    requested &&
    assessMerchPhrase(requested, { artistName: name }).tier !== 'skip'
  ) {
    return requested;
  }
  try {
    const candidates = await getMerchSourceCandidates(params.profileId);
    return recommendMerchSource(candidates)?.sourceText ?? null;
  } catch (error) {
    logger.warn('[merch] phrase lookup failed; printing the name alone', {
      err: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
