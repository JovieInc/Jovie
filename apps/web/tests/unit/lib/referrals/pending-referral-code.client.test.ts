import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearPendingReferralCode,
  readPendingReferralCode,
  writePendingReferralCode,
} from '@/lib/referrals/pending-referral-code.client';

describe('pending-referral-code.client', () => {
  beforeEach(() => {
    clearPendingReferralCode();
  });

  afterEach(() => {
    clearPendingReferralCode();
  });

  it('round-trips a trimmed code in sessionStorage', () => {
    writePendingReferralCode('  artist-code  ');
    expect(readPendingReferralCode()).toBe('artist-code');
    clearPendingReferralCode();
    expect(readPendingReferralCode()).toBeNull();
  });
});
