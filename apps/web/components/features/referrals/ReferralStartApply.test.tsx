import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPendingReferralCode,
  readPendingReferralCode,
  writePendingReferralCode,
} from '@/lib/referrals/pending-referral-code.client';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { ReferralStartApply } from './ReferralStartApply';

const searchParams = new URLSearchParams();

const authState = {
  isLoaded: true,
  isSignedIn: false,
  userId: null as string | null,
  sessionId: null as string | null,
  getToken: async () => null,
  signOut: vi.fn(),
};

vi.mock('next/navigation', () => ({
  useSearchParams: () => searchParams,
}));

vi.mock('@/hooks/useJovieAuth', () => ({
  useAuthSafe: () => authState,
}));

describe('ReferralStartApply', () => {
  beforeEach(() => {
    searchParams.delete('ref');
    authState.isLoaded = true;
    authState.isSignedIn = false;
    clearPendingReferralCode();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearPendingReferralCode();
  });

  it('posts apply once when signed in with ref', async () => {
    searchParams.set('ref', 'artist-code');
    authState.isSignedIn = true;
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

  it('does not post when signed out and auth has not loaded', () => {
    searchParams.set('ref', 'artist-code');
    authState.isLoaded = false;
    authState.isSignedIn = false;
    renderWithQueryClient(<ReferralStartApply isSignedIn={false} />);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('persists ref while signed out', () => {
    searchParams.set('ref', 'artist-code');
    renderWithQueryClient(<ReferralStartApply isSignedIn={false} />);
    expect(readPendingReferralCode()).toBe('artist-code');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('applies after in-tab OTP when SSR still says signed out', async () => {
    searchParams.set('ref', 'artist-code');
    const view = renderWithQueryClient(
      <ReferralStartApply isSignedIn={false} />
    );
    expect(fetch).not.toHaveBeenCalled();

    authState.isSignedIn = true;
    view.rerender(<ReferralStartApply isSignedIn={false} />);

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

  it('applies stored ref after OAuth returns to /start without ?ref=', async () => {
    writePendingReferralCode('artist-code');
    searchParams.delete('ref');
    authState.isSignedIn = true;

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

  it('clears pending storage after successful apply', async () => {
    writePendingReferralCode('artist-code');
    authState.isSignedIn = true;
    renderWithQueryClient(<ReferralStartApply isSignedIn />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await waitFor(() => expect(readPendingReferralCode()).toBeNull());
  });

  it('clears pending storage on non-retryable 400', async () => {
    writePendingReferralCode('bad-code');
    authState.isSignedIn = true;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 400 })
    );
    renderWithQueryClient(<ReferralStartApply isSignedIn />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await waitFor(() => expect(readPendingReferralCode()).toBeNull());
  });
});
