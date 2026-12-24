import { CLAIM_VERIFICATION_CARD_PREFIX } from './claim-verification';

/** Profile id from a claim card's idempotency key, or null for other cards. */
export function profileIdFromClaimCardKey(key: string): string | null {
  return key.startsWith(CLAIM_VERIFICATION_CARD_PREFIX)
    ? key.slice(CLAIM_VERIFICATION_CARD_PREFIX.length).split('.')[0] || null
    : null;
}
