import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  dashboard: vi.fn(),
  preview: vi.fn(),
}));

vi.mock('@/app/app/(shell)/dashboard/actions', () => ({
  getDashboardData: mocks.dashboard,
}));
vi.mock('@/lib/billing/upgrade-preview.server', () => ({
  loadUpgradePreview: mocks.preview,
}));
vi.mock('./CheckoutSuccessClient', () => ({
  CheckoutSuccessClient: () => null,
}));

import CheckoutSuccessPage from './page';

const PREVIEW = {
  artist: {
    id: 'profile-1',
    username: 'artist',
    displayName: 'Artist',
    avatarUrl: null,
    bio: null,
    isVerified: false,
  },
  releases: [
    {
      id: 'next',
      title: 'Next',
      slug: 'next',
      releaseType: 'single',
      releaseDate: '2999-01-01',
      artworkUrl: null,
      artistNames: ['Artist'],
    },
  ],
};

beforeEach(() => {
  mocks.dashboard.mockReset();
  mocks.preview.mockReset();
});

it("passes the buyer's own page and the countdown step to the client", async () => {
  mocks.dashboard.mockResolvedValue({ selectedProfile: { id: 'profile-1' } });
  mocks.preview.mockResolvedValue(PREVIEW);
  const page = await CheckoutSuccessPage();
  expect(mocks.preview).toHaveBeenCalledWith({ id: 'profile-1' });
  expect(page.props).toMatchObject({
    preview: PREVIEW,
    nextStep: { kind: 'countdown', href: '/artist/next', pageHref: '/artist' },
  });
});

it('never blocks the confirmation on a failed preview', async () => {
  mocks.dashboard.mockRejectedValue(new Error('db down'));
  const page = await CheckoutSuccessPage();
  expect(page.props).toMatchObject({ preview: null, nextStep: null });
});

const signedOut = vi.hoisted(() => ({ retrieve: vi.fn(), limit: vi.fn() }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/stripe/client', () => ({
  stripe: { checkout: { sessions: { retrieve: signedOut.retrieve } } },
}));
vi.mock('@/lib/rate-limit', () => ({
  apiLimiter: { limit: signedOut.limit },
  getClientIP: () => '127.0.0.1',
}));

it('acknowledges only settled checkout on another browser and sends sign-in back to that receipt', async () => {
  const { SignedOutCheckout } = await import('./SignedOutCheckout');
  const id = 'cs_test_12345678901234567890';
  const returnTo = '/billing/success?session_id=' + id;
  signedOut.limit.mockResolvedValue({ success: true });
  const session = {
    mode: 'subscription',
    status: 'complete',
    metadata: { user_id: 'private-buyer' },
  };
  signedOut.retrieve
    .mockResolvedValueOnce({ ...session, payment_status: 'paid' })
    .mockResolvedValueOnce({ ...session, payment_status: 'unpaid' })
    .mockRejectedValueOnce(new Error('offline'));
  const result = await SignedOutCheckout({ returnTo });
  expect(result.props.title).toBe('Payment received');
  expect(result.props.primary.label).toBe('Sign In');
  const link = new URL(result.props.primary.href, 'https://example.org');
  expect(link.pathname).toBe('/signin');
  expect(link.searchParams.get('redirect_url')).toBe(returnTo);
  expect(link.searchParams.get('continue_checkout')).toBe('1');
  expect(JSON.stringify(result.props)).not.toContain('private-buyer');
  for (const target of [
    returnTo,
    returnTo,
    '/billing/success?session_id=invalid',
  ]) {
    expect((await SignedOutCheckout({ returnTo: target })).props.title).toBe(
      'Check your payment'
    );
  }
  expect(signedOut.retrieve).toHaveBeenCalledTimes(3);
});
