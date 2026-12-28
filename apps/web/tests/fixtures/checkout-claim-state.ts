import { vi } from 'vitest';
import * as checkoutClaim from '@/lib/claim/checkout-claim-state.server';

import * as sessions from '@/lib/stripe/checkout-sessions';
import * as contract from '@/lib/stripe/price-contract';

/**
 * Sets what checkout learns about the buyer's artist claim. The real read is
 * covered by checkout-claim-state.server.test.ts.
 */
export function stubCheckoutClaimState(
  state: checkoutClaim.CheckoutClaimState = 'clear'
) {
  vi.spyOn(sessions, 'withCheckoutLock').mockImplementation(
    (_customer, _user, _options, run) => run(async session => session)
  );
  vi.spyOn(sessions, 'listOpenCheckouts').mockResolvedValue([]);
  vi.spyOn(contract, 'assertCheckoutPriceContract').mockResolvedValue(
    undefined
  );
  return vi
    .spyOn(checkoutClaim, 'readCheckoutClaimState')
    .mockResolvedValue(state);
}
