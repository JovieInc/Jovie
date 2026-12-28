import { describe, expect, it } from 'vitest';
import {
  buildRetouchUnavailableAssistantMessage,
  detectRetouchIntent,
  resolveRetouchCapability,
} from '@/lib/chat/retouch-capability';
import { PRO_PLAN_DISPLAY_NAME as PRO_NAME } from '@/lib/config/plan-prices';

describe('retouch capability resolution', () => {
  it('marks retouch unavailable when the account lacks the entitlement', () => {
    const capability = resolveRetouchCapability({
      entitlements: {
        canAccessAiRetouching: false,
      } as Awaited<
        ReturnType<
          typeof import('@/lib/entitlements/server').getCurrentUserEntitlements
        >
      >,
    });

    expect(capability).toEqual({
      availability: 'unavailable',
      reason: `Image retouching requires the ${PRO_NAME} plan.`,
      reasonCode: 'PLAN_UNAVAILABLE',
    });
  });

  it('marks retouch unavailable when execution is not provisioned', () => {
    const capability = resolveRetouchCapability({
      entitlements: {
        canAccessAiRetouching: true,
      } as Awaited<
        ReturnType<
          typeof import('@/lib/entitlements/server').getCurrentUserEntitlements
        >
      >,
    });

    expect(capability).toEqual({
      availability: 'unavailable',
      reason: "Photo retouching isn't available yet.",
      reasonCode: 'TOOL_UNPROVISIONED',
    });
  });

  it('never pitches a plan for retouch while no plan can run it', () => {
    expect(
      resolveRetouchCapability({ entitlements: null, provisioned: false })
        .reasonCode
    ).toBe('TOOL_UNPROVISIONED');
  });

  it('marks retouch available when entitled and provisioned', () => {
    const capability = resolveRetouchCapability({
      entitlements: {
        canAccessAiRetouching: true,
      } as Awaited<
        ReturnType<
          typeof import('@/lib/entitlements/server').getCurrentUserEntitlements
        >
      >,
      provisioned: true,
    });

    expect(capability).toEqual({
      availability: 'available',
      reason: null,
      reasonCode: null,
    });
  });

  it('detects retouch requests from natural language and tool intent', () => {
    expect(
      detectRetouchIntent({
        text: 'Retouch this image',
      })
    ).toBe(true);
    expect(
      detectRetouchIntent({
        text: 'Touch up my press photo',
      })
    ).toBe(true);
    expect(
      detectRetouchIntent({
        text: 'Write my bio',
        toolIntent: 'image_retouch',
      })
    ).toBe(true);
    expect(
      detectRetouchIntent({
        text: 'Draft a release pitch',
      })
    ).toBe(false);
  });

  it('builds a durable assistant recovery message', () => {
    expect(
      buildRetouchUnavailableAssistantMessage({
        availability: 'unavailable',
        reason: "Photo retouching isn't available yet.",
        reasonCode: 'TOOL_UNPROVISIONED',
      })
    ).toContain('retouch direction');
  });
});
