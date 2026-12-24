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
