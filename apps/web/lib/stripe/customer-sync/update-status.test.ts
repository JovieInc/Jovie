import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateUserBillingStatus } from './update-status';

const mocks = vi.hoisted(() => ({
  apply: vi.fn(),
  capture: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock('@/lib/db/billing-status', () => ({
  applyBillingUpdateWithAudit: mocks.apply,
}));
vi.mock('@/lib/observability/revenue-spine', () => ({
  captureRevenueSpineFailure: mocks.capture,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureCriticalError: vi.fn(),
  captureWarning: vi.fn(),
}));
vi.mock('./queries', () => ({ fetchUserBillingDataByIdentity: mocks.fetch }));

const USER_ID = '11111111-1111-4111-8111-111111111111';
const options = {
  clerkUserId: 'user_legacy_provider_id',
  isPro: true,
  plan: 'pro',
} as const;
const user = {
  id: USER_ID,
  billingVersion: 1,
  isPro: false,
  plan: 'free',
  lastBillingEventAt: null,
};

describe('billing synchronization failure reporting', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    mocks.fetch.mockResolvedValue({ success: true, data: user });
    mocks.apply.mockResolvedValue({ appUserId: USER_ID });
  });
  afterEach(() => vi.useRealTimers());

  it('reports an unavailable billing read without provider identifiers', async () => {
    mocks.fetch.mockResolvedValue({ success: false });
    expect((await updateUserBillingStatus(options)).success).toBe(false);
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith({
      reportingOwner: 'billing-update',
      stage: 'stripe_sync',
      failureCode: 'billing_unavailable',
      severity: 'blocked',
      userId: options.clerkUserId,
    });
  });

  it.each([false, true])(
    'reports a failed write with the resolved app identity (retry=%s)',
    async retry => {
      const error = Object.assign(new Error('private database detail'), {
        code: '42501',
      });
      if (retry) mocks.apply.mockResolvedValueOnce(null);
      mocks.apply.mockRejectedValueOnce(error);
      expect((await updateUserBillingStatus(options)).success).toBe(false);
      expect(mocks.capture).toHaveBeenCalledExactlyOnceWith({
        reportingOwner: 'billing-update',
        stage: 'stripe_sync',
        severity: 'blocked',
        userId: USER_ID,
        error,
      });
    }
  );

  it('reports a failed retry read exactly once', async () => {
    mocks.apply.mockResolvedValueOnce(null);
    mocks.fetch
      .mockResolvedValueOnce({ success: true, data: user })
      .mockResolvedValueOnce({ success: false });
    expect((await updateUserBillingStatus(options)).success).toBe(false);
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith({
      reportingOwner: 'billing-update',
      stage: 'stripe_sync',
      failureCode: 'billing_unavailable',
      severity: 'blocked',
      userId: USER_ID,
    });
  });

  it('reports exhausted concurrency retries once, with no provider IDs in the contract', async () => {
    mocks.apply.mockResolvedValue(null);
    const result = updateUserBillingStatus(options);
    await vi.runAllTimersAsync();
    expect((await result).success).toBe(false);
    expect(mocks.capture).toHaveBeenCalledExactlyOnceWith({
      reportingOwner: 'billing-update',
      stage: 'stripe_sync',
      failureCode: 'concurrent_update',
      severity: 'blocked',
      userId: USER_ID,
    });
  });

  it('marks a completed lookup with no matching user as terminal (JOV-14727)', async () => {
    mocks.fetch.mockResolvedValue({ success: false, error: 'User not found' });
    expect(await updateUserBillingStatus(options)).toMatchObject({
      success: false,
      error: 'User not found',
      userNotFound: true,
    });
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('leaves a deletion during retry to the event owner', async () => {
    mocks.apply.mockResolvedValueOnce(null);
    mocks.fetch
      .mockResolvedValueOnce({ success: true, data: user })
      .mockResolvedValueOnce({ success: false, error: 'User not found' });
    expect((await updateUserBillingStatus(options)).userNotFound).toBe(true);
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('keeps a failed lookup retryable, never terminal', async () => {
    mocks.fetch.mockResolvedValue({
      success: false,
      error: 'Failed to retrieve billing data',
    });
    const result = await updateUserBillingStatus(options);
    expect(result.success).toBe(false);
    expect(result.userNotFound).toBe(false);
  });

  it('does not report successful or stale deliveries as failures', async () => {
    expect((await updateUserBillingStatus(options)).success).toBe(true);
    mocks.fetch.mockResolvedValue({
      success: true,
      data: { ...user, lastBillingEventAt: new Date('2026-10-15') },
    });
    expect(
      await updateUserBillingStatus({
        ...options,
        stripeEventTimestamp: new Date('2026-10-14'),
      })
    ).toMatchObject({ success: true, skipped: true });
    expect(mocks.capture).not.toHaveBeenCalled();
  });
});

describe('soft-deleted users (billing-lifecycle TLA-ts model)', () => {
  const deletedUser = {
    ...user,
    isPro: false,
    stripeSubscriptionId: null,
    deletedAt: new Date('2026-12-01'),
  };

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.fetch.mockResolvedValue({ success: true, data: deletedUser });
    mocks.apply.mockResolvedValue({ appUserId: USER_ID });
  });

  it('never grants a plan to a deleted account, even from a later webhook', async () => {
    const result = await updateUserBillingStatus({
      ...options,
      stripeSubscriptionId: 'sub_after_delete',
      stripeEventId: 'evt_renewal',
    });
    expect(result).toMatchObject({
      success: true,
      skipped: true,
      skipReason: 'user_deleted',
      appUserId: USER_ID,
    });
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it('skips once a deletion committed between the read and the guarded write', async () => {
    mocks.fetch
      .mockResolvedValueOnce({ success: true, data: user })
      .mockResolvedValueOnce({ success: true, data: deletedUser });
    mocks.apply.mockResolvedValueOnce(null);
    const result = await updateUserBillingStatus(options);
    expect(result).toMatchObject({ skipped: true, skipReason: 'user_deleted' });
    expect(mocks.apply).toHaveBeenCalledOnce();
  });

  it('still records a downgrade on a deleted account', async () => {
    const result = await updateUserBillingStatus({
      ...options,
      isPro: false,
      plan: 'free',
    });
    expect(result).toMatchObject({ success: true });
    expect(result.skipped).toBeFalsy();
    expect(mocks.apply).toHaveBeenCalledOnce();
  });
});

it('a repeated repair and a concurrent billing change cannot grant twice', async () => {
  mocks.apply
    .mockReset()
    .mockResolvedValueOnce({ appUserId: USER_ID, deduplicated: false });
  const account = { ...user, stripeCustomerId: 'cus_test' };
  const repair = {
    ...options,
    stripeCustomerId: 'cus_test',
    repairFreeAccount: { id: USER_ID, billingVersion: 1 },
  };
  mocks.fetch
    .mockResolvedValueOnce({ success: true, data: account })
    .mockResolvedValueOnce({
      success: true,
      data: { ...account, billingVersion: 2, isPro: true },
    })
    .mockResolvedValueOnce({
      success: true,
      data: { ...account, stripeCustomerId: 'cus_other' },
    })
    .mockResolvedValueOnce({ success: true, data: account });
  expect((await updateUserBillingStatus(repair)).success).toBe(true);
  expect((await updateUserBillingStatus(repair)).skipped).toBe(true);
  expect((await updateUserBillingStatus(repair)).skipped).toBe(true);
  expect(mocks.apply).toHaveBeenCalledTimes(1);
  mocks.apply.mockResolvedValueOnce(null);
  expect((await updateUserBillingStatus(repair)).skipped).toBe(true);
  expect(mocks.apply).toHaveBeenCalledTimes(2);
});
