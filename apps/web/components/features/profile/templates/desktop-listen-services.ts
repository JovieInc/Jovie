import type { AvailableDSP } from '@/lib/dsp';
import type { Artist } from '@/types/db';

/**
 * Props for the shared streaming selector on the artist Listen card and
 * catalog side rail.
 */
export function listenServiceProps(artist: Artist, dsps: AvailableDSP[]) {
  return {
    artist,
    handle: artist.handle,
    dspsOverride: dsps,
    emptyStateClassName:
      'rounded-2xl border-white/8 bg-white/[0.04] shadow-none',
    hideHelpText: true,
  } as const;
}
