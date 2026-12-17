import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockAddBreadcrumb, mockTrackServerEvent } = vi.hoisted(() => ({
  mockAddBreadcrumb: vi.fn(),
  mockTrackServerEvent: vi.fn().mockResolvedValue({
    ok: true,
    eventId: 'event-1',
  }),
}));

vi.mock('@sentry/nextjs', () => ({
  addBreadcrumb: mockAddBreadcrumb,
}));

vi.mock('@/lib/server-analytics', () => ({
  trackServerEvent: mockTrackServerEvent,
}));

import {
  logDeniedVerdict,
  logEntitlementDenial,
} from '@/lib/entitlements/demand-signal';
import { decideEntitlement } from '@/lib/entitlements/verdict';

describe('logEntitlementDenial', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('records demand signal as breadcrumb + analytics, never as an exception', async () => {
    await logEntitlementDenial({
      gate: 'canAccessTasksWorkspace',
      source: 'chat-tool-locked-stub',
      toolName: 'manageTasks',
      planRequired: 'Pro',
      message: 'Tasks requires a Pro plan.',
    });

    expect(mockAddBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'entitlement-denial',
        message: 'plan_gate_denied',
        level: 'info',
        data: expect.objectContaining({
          gate: 'canAccessTasksWorkspace',
          toolName: 'manageTasks',
        }),
      })
    );
    expect(mockTrackServerEvent).toHaveBeenCalledWith(
      'entitlement_denial',
      expect.objectContaining({
        gate: 'canAccessTasksWorkspace',
        source: 'chat-tool-locked-stub',
      }),
      undefined
    );
  });

  it('sends a denied verdict through the same stream with plan and usage (JOV-17481)', async () => {
    const verdict = decideEntitlement(
      { plan: 'free', billingVerification: 'verified', contactsLimit: 100 },
      'contactsLimit',
      { used: 100 }
    );
    if (verdict.allowed) throw new Error('expected a denial');

    await logDeniedVerdict(verdict, {
      surface: 'web',
      source: 'server-action',
      userId: 'user-1',
      plan: 'free',
    });

    expect(mockTrackServerEvent).toHaveBeenCalledWith(
      'entitlement_denial',
      expect.objectContaining({
        gate: 'contactsLimit',
        surface: 'web',
        source: 'server-action',
        code: 'QUOTA_EXHAUSTED',
        planRequired: 'pro',
        currentPlan: 'free',
        used: 100,
        limit: 100,
      }),
      'user-1'
    );
  });
});
