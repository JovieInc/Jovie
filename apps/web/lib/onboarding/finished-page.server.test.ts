import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_UPGRADE_PREVIEW } from '@/lib/billing/upgrade-preview';

const mocks = vi.hoisted(() => ({
  claimState: vi.fn(),
  dashboard: vi.fn(),
  preview: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/app/app/(shell)/dashboard/actions', () => ({
  getDashboardDataFresh: mocks.dashboard,
}));
vi.mock('@/lib/claim/checkout-claim-state.server', () => ({
  readCheckoutClaimState: mocks.claimState,
}));
vi.mock('@/lib/billing/upgrade-preview.server', () => ({
  loadUpgradePreview: mocks.preview,
}));

import { loadFinishedPage } from './finished-page.server';

const PUBLISHED = {
  isPublic: true,
  isClaimed: true,
  onboardingCompletedAt: new Date(0),
};
const PRIVATE = { ...PUBLISHED, isPublic: false };

describe('loadFinishedPage', () => {
  beforeEach(() => {
    mocks.claimState.mockResolvedValue('clear');
    mocks.dashboard.mockResolvedValue({ selectedProfile: PUBLISHED });
    mocks.preview.mockResolvedValue(DEMO_UPGRADE_PREVIEW);
  });

  it('is live only for a published, claimed, finished page', async () => {
    expect(await loadFinishedPage('app-user')).toEqual({
      preview: DEMO_UPGRADE_PREVIEW,
      live: true,
    });
  });

  it('is not live while we still have to confirm who they are', async () => {
    mocks.claimState.mockResolvedValue('proof_pending');
    mocks.dashboard.mockResolvedValue({ selectedProfile: PRIVATE });
    expect(await loadFinishedPage('app-user')).toMatchObject({ live: false });
  });

  it.each([
    ['turned down', 'turned_down', PRIVATE],
    ['private for another reason', 'clear', PRIVATE],
    ['unfinished', 'clear', { ...PUBLISHED, onboardingCompletedAt: null }],
    ['missing', 'clear', null],
  ])('shows nothing when the page is %s', async (_name, state, profile) => {
    mocks.claimState.mockResolvedValue(state);
    mocks.dashboard.mockResolvedValue({ selectedProfile: profile });
    expect(await loadFinishedPage('app-user')).toBeNull();
  });
});
