import { beforeEach, describe, expect, it, vi } from 'vitest';

const count = vi.hoisted(() => vi.fn());
vi.mock('@sentry/nextjs', () => ({ metrics: { count } }));

const {
  mockGetCurrentUserEntitlements,
  mockReadCachedBillingStatus,
  mockLogEntitlementDenial,
} = vi.hoisted(() => ({
  mockGetCurrentUserEntitlements: vi.fn(),
  mockReadCachedBillingStatus: vi.fn(),
  mockLogEntitlementDenial: vi.fn(),
}));

vi.mock('server-only', () => ({}));

vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: mockGetCurrentUserEntitlements,
}));

// Generation-fenced read (only snapshots no billing write invalidated).
vi.mock('@/lib/entitlements/billing-status-cache-generation', () => ({
  readCurrentCachedBillingStatus: mockReadCachedBillingStatus,
}));

vi.mock('@/lib/entitlements/demand-signal', () => ({
  logDeniedVerdict: mockLogEntitlementDenial,
}));

describe('tasks entitlement gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockReadCachedBillingStatus.mockResolvedValue(null);
  });

  it('reads task workspace access from current user entitlements', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValue({
      canAccessTasksWorkspace: true,
      canGenerateReleasePlans: false,
    });

    const { canAccessTasksWorkspace, canGenerateReleasePlans } = await import(
      '@/lib/entitlements/tasks-gate'
    );

    await expect(canAccessTasksWorkspace()).resolves.toBe(true);
    await expect(canGenerateReleasePlans()).resolves.toBe(false);
  });

  it('mounts Tasks when fresh entitlements already grant workspace access', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValue({
      canAccessTasksWorkspace: true,
      billingVerification: 'verified',
      userId: 'user_pro',
    });

    const { resolveTasksWorkspaceMountAccess } = await import(
      '@/lib/entitlements/tasks-gate'
    );

    await expect(resolveTasksWorkspaceMountAccess()).resolves.toBe(true);
    expect(mockGetCurrentUserEntitlements).toHaveBeenCalledWith({
      session: 'fresh',
    });
    expect(mockReadCachedBillingStatus).not.toHaveBeenCalled();
  });

  it('mounts Tasks when entitlements lag unavailable but Redis status cache is Pro', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValue({
      canAccessTasksWorkspace: false,
      billingVerification: 'unavailable',
      userId: 'user_pro_lag',
      plan: 'free',
    });
    mockReadCachedBillingStatus.mockResolvedValue({
      payload: {
        isPro: true,
        plan: 'pro',
        stripeCustomerId: 'cus_1',
        stripeSubscriptionId: 'sub_1',
        trialStartedAt: null,
        trialEndsAt: null,
        trialNotificationsSent: 0,
      },
      cachedAt: '2026-12-01T22:00:00.000Z',
    });

    const { resolveTasksWorkspaceMountAccess } = await import(
      '@/lib/entitlements/tasks-gate'
    );

    await expect(resolveTasksWorkspaceMountAccess()).resolves.toBe(true);
    expect(mockGetCurrentUserEntitlements).toHaveBeenCalledWith({
      session: 'fresh',
    });
    expect(mockGetCurrentUserEntitlements).toHaveBeenCalledTimes(2);
    expect(mockReadCachedBillingStatus).toHaveBeenCalledWith('user_pro_lag');
  });

  it('keeps the upgrade lock when billing is verified free', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValue({
      canAccessTasksWorkspace: false,
      billingVerification: 'verified',
      userId: 'user_free',
      plan: 'free',
    });

    const { resolveTasksWorkspaceMountAccess } = await import(
      '@/lib/entitlements/tasks-gate'
    );

    await expect(resolveTasksWorkspaceMountAccess()).resolves.toBe(false);
    expect(mockReadCachedBillingStatus).not.toHaveBeenCalled();
  });

  it('keeps the upgrade lock when billing is unavailable and no Pro cache exists', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValue({
      canAccessTasksWorkspace: false,
      billingVerification: 'unavailable',
      userId: 'user_unknown',
      plan: 'free',
    });
    mockReadCachedBillingStatus.mockResolvedValue(null);

    const { resolveTasksWorkspaceMountAccess } = await import(
      '@/lib/entitlements/tasks-gate'
    );

    await expect(resolveTasksWorkspaceMountAccess()).resolves.toBe(false);
    expect(mockReadCachedBillingStatus).toHaveBeenCalledWith('user_unknown');
  });

  it('allows paid users through task workspace guards', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValue({
      canAccessTasksWorkspace: true,
      canGenerateReleasePlans: true,
    });

    const { requireReleasePlanGenerationAccess, requireTasksWorkspaceAccess } =
      await import('@/lib/entitlements/tasks-gate');

    await expect(requireTasksWorkspaceAccess()).resolves.toBeUndefined();
    await expect(requireReleasePlanGenerationAccess()).resolves.toBeUndefined();
  });

  it('throws typed upgrade errors for locked task capabilities', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValue({
      canAccessTasksWorkspace: false,
      canGenerateReleasePlans: false,
    });

    const {
      requireReleasePlanGenerationAccess,
      requireTasksWorkspaceAccess,
      TasksUpgradeRequiredError,
    } = await import('@/lib/entitlements/tasks-gate');

    await expect(requireTasksWorkspaceAccess()).rejects.toMatchObject({
      name: 'TasksUpgradeRequiredError',
      code: 'TASKS_WORKSPACE_LOCKED',
      message: 'Tasks requires a Jovie Pro plan.',
    });
    expect(count).toHaveBeenCalledExactlyOnceWith('tasks.plan_locked', 1);
    await expect(requireReleasePlanGenerationAccess()).rejects.toMatchObject({
      name: 'TasksUpgradeRequiredError',
      code: 'RELEASE_PLAN_LOCKED',
      message: 'Release plans require a Max plan.',
    });

    await expect(requireTasksWorkspaceAccess()).rejects.toBeInstanceOf(
      TasksUpgradeRequiredError
    );
  });

  it('names Max, the only plan that grants release plans, in the denial and demand signal (JOV-17481)', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValue({
      userId: 'user_pro',
      plan: 'pro',
      billingVerification: 'verified',
      canAccessTasksWorkspace: true,
      canGenerateReleasePlans: false,
    });

    const { requireReleasePlanGenerationAccess } = await import(
      '@/lib/entitlements/tasks-gate'
    );

    await expect(requireReleasePlanGenerationAccess()).rejects.toMatchObject({
      code: 'RELEASE_PLAN_LOCKED',
      message: 'Release plans require a Max plan.',
    });
    expect(mockLogEntitlementDenial).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'canGenerateReleasePlans',
        code: 'ENTITLEMENT_REQUIRED',
        upgrade: expect.objectContaining({ planId: 'max' }),
      }),
      expect.objectContaining({
        surface: 'web',
        source: 'server-action',
        userId: 'user_pro',
        plan: 'pro',
      })
    );
  });

  it('asks for a retry instead of an upgrade when billing is unavailable', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValue({
      userId: 'user_unknown',
      plan: 'free',
      billingVerification: 'unavailable',
      canAccessTasksWorkspace: false,
    });

    const { requireTasksWorkspaceAccess } = await import(
      '@/lib/entitlements/tasks-gate'
    );

    await expect(requireTasksWorkspaceAccess()).rejects.toMatchObject({
      code: 'TASKS_WORKSPACE_LOCKED',
      message: "We couldn't confirm your plan just now. Try again in a moment.",
    });
    expect(count).not.toHaveBeenCalled();
  });
});
