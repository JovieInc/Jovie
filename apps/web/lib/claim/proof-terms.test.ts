import { describe, expect, it } from 'vitest';
import { PROOF_PENDING_TERMS } from './proof-terms';

describe('proof terms', () => {
  it('says plainly that proof, not payment, publishes the profile', () => {
    expect(PROOF_PENDING_TERMS).toContain('stays private until we confirm');
    expect(PROOF_PENDING_TERMS).toContain(
      "Paying doesn't publish it or replace that check"
    );
    // The remedy is part of the terms at the moment of purchase.
    expect(PROOF_PENDING_TERMS).toContain(
      'cancel your subscription and refund your first month'
    );
  });

  it('promises no waiting time before proof is sent', () => {
    expect(PROOF_PENDING_TERMS).not.toMatch(/within|hours|days/i);
  });

  it('calls it the artist profile and promises nothing beyond the refund', () => {
    expect(PROOF_PENDING_TERMS).not.toMatch(/your page|everything else/i);
  });
});
