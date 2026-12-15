import type { SpotifyImportResult } from '@/lib/discography/spotify-import';

const ALL_SKIP_ERROR_PREFIX = 'Skipped all ';

/**
 * A catalog that exists but was entirely skipped must not report success.
 * Otherwise status derivation marks the import complete with zero releases
 * (TIM-240). Returns whether the result may still be treated as successful.
 */
export function settleSpotifyImportSuccess(
  result: SpotifyImportResult
): boolean {
  const shared = result.sharedAlbums ?? 0;
  const inFlight = result.inFlightAlbums ?? 0;
  const skippedAll =
    result.total > 0 &&
    result.imported === 0 &&
    result.failed === 0 &&
    shared + inFlight === result.total;
  if (skippedAll) {
    const reasons: string[] = [];
    if (shared > 0) {
      reasons.push(`${shared} already on Jovie under another profile`);
    }
    if (inFlight > 0) {
      reasons.push(`${inFlight} another import is in flight`);
    }
    result.errors.push(
      `${ALL_SKIP_ERROR_PREFIX}${result.total} release(s): ${reasons.join('; ')}`
    );
  }
  return result.failed === 0 && !skippedAll;
}
