import type { DoorKey } from './doors';
import { DOOR_REGISTRY } from './registry';

export interface CertificationLedger {
  /** True only when the door holds a current certification. */
  isCertified(door: DoorKey): boolean | Promise<boolean>;
}

// JOV-17979, Dec 26 10:54 UTC: release conditions met for the public
// claim story. Reassigning either door to another issue revokes its approval.
export const RELEASE_LEDGER: CertificationLedger = {
  isCertified: door =>
    (door === 'route:/you' || door === 'route:/u') &&
    DOOR_REGISTRY.doors[door]?.issue === 'JOV-18097',
};
