import type { DoorKey } from './doors';

/**
 * Certification ledger read interface (JOV-17788). Sub-issue 3 of JOV-17787
 * backs it with real certification receipts; until then every caller gets
 * {@link UNCERTIFIED_LEDGER}, so nothing outside the baseline becomes visible.
 */
export interface CertificationLedger {
  /** True only when the door holds a current certification. */
  isCertified(door: DoorKey): boolean | Promise<boolean>;
}

export const UNCERTIFIED_LEDGER: CertificationLedger = {
  isCertified: () => false,
};
