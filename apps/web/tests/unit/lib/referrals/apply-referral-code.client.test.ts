import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyReferralCode } from '@/lib/referrals/apply-referral-code.client';

describe('applyReferralCode', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('POSTs the code to referrals apply', async () => {
    await applyReferralCode('artist-code');
    expect(fetch).toHaveBeenCalledWith(
      '/api/referrals/apply',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ code: 'artist-code' }),
      })
    );
  });

  it('throws when the response is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500 })
    );
    await expect(applyReferralCode('x')).rejects.toEqual(
      expect.objectContaining({ name: 'ReferralApplyError', status: 500 })
    );
  });
});
