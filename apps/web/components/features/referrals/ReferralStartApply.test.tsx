import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { ReferralStartApply } from './ReferralStartApply';

const searchParams = new URLSearchParams();
vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
}));

describe('ReferralStartApply', () => {
  beforeEach(() => {
    searchParams.delete('ref');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts apply once when signed in with ref', async () => {
    searchParams.set('ref', 'artist-code');
    renderWithQueryClient(<ReferralStartApply isSignedIn />);
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/referrals/apply',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ code: 'artist-code' }),
        })
      )
    );
  });

  it('does not post when signed out', () => {
    searchParams.set('ref', 'artist-code');
    renderWithQueryClient(<ReferralStartApply isSignedIn={false} />);
    expect(fetch).not.toHaveBeenCalled();
  });
});
