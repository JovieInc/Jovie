import { vi } from 'vitest';
import * as checkoutClaim from '@/lib/claim/checkout-claim-state.server';

/**
 * Sets what checkout learns about the buyer's artist claim. The real read is
 * covered by checkout-claim-state.server.test.ts.
 */
export function stubCheckoutClaimState(
  state: checkoutClaim.CheckoutClaimState = 'clear'
) {
  return vi
    .spyOn(checkoutClaim, 'readCheckoutClaimState')
    .mockResolvedValue(state);
}
