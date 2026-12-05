import { getRegistryEntry } from '@/lib/dsp-registry';
import { getCanonicalProfileDSPs } from '@/lib/profile-dsps';

/** Music actions use listening destinations; other profile links stay intact. */
export function getProfileListeningDSPs(
  ...args: Parameters<typeof getCanonicalProfileDSPs>
) {
  return getCanonicalProfileDSPs(...args).filter(
    dsp => getRegistryEntry(dsp.key)?.showOnListenPage
  );
}
