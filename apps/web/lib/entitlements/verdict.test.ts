import { describe, expect, it } from 'vitest';

import { FEATURE_CATALOG } from './features';
import { ENTITLEMENT_REGISTRY, type PlanId } from './registry';
import { presentDenial } from './surfaces';
import {
  decideEntitlement,
  type EntitlementKey,
  lowestPlanGranting,
  toDenialSignal,
} from './verdict';

const resolved = (plan: PlanId, extra: Record<string, unknown> = {}) => ({
  plan,
  billingVerification: 'verified',
  ...ENTITLEMENT_REGISTRY[plan].booleans,
  ...ENTITLEMENT_REGISTRY[plan].limits,
  ...extra,
});

function denied(
  verdict: ReturnType<typeof decideEntitlement>
): Extract<ReturnType<typeof decideEntitlement>, { allowed: false }> {
  if (verdict.allowed) throw new Error('expected a denial');
  return verdict;
}

describe('decideEntitlement', () => {
  it('denies a paid feature on Free and names the lowest plan from the registry', () => {
    const verdict = denied(
      decideEntitlement(resolved('free'), 'canAccessMerchCreation')
    );
    expect(verdict.code).toBe('ENTITLEMENT_REQUIRED');
    expect(verdict.upgrade).toEqual({
      eligible: true,
      planId: 'pro',
      routeRef: 'billing.upgrade',
    });
  });

  it('names Max, not Pro, for a Max-only feature', () => {
    expect(lowestPlanGranting('canGenerateReleasePlans')).toBe('max');
    const verdict = denied(
      decideEntitlement(resolved('pro'), 'canGenerateReleasePlans')
    );
    expect(verdict.upgrade?.planId).toBe('max');
  });

  it('allows a granted feature', () => {
    expect(
      decideEntitlement(resolved('pro'), 'canAccessMerchCreation')
    ).toEqual({ allowed: true, key: 'canAccessMerchCreation' });
  });

  it('never pitches an upgrade when billing is unverified', () => {
    const verdict = denied(
      decideEntitlement(
        resolved('free', { billingVerification: 'unavailable' }),
        'canAccessTasksWorkspace'
      )
    );
    expect(verdict).toMatchObject({
      code: 'ENTITLEMENT_UNVERIFIED',
      retryable: true,
      upgrade: null,
    });
  });

  it('meters limits: under, at and over', () => {
    const free = resolved('free');
    expect(decideEntitlement(free, 'contactsLimit', { used: 99 }).allowed).toBe(
      true
    );
    const over = denied(
      decideEntitlement(free, 'contactsLimit', { used: 100 })
    );
    expect(over).toMatchObject({
      code: 'QUOTA_EXHAUSTED',
      used: 100,
      limit: 100,
    });
    expect(over.upgrade?.planId).toBe('pro');
  });

  it('treats null as unlimited', () => {
    expect(
      decideEntitlement(resolved('pro'), 'contactsLimit', { used: 1e6 }).allowed
    ).toBe(true);
  });

  it('offers Max when Pro hits a limit Max raises, and no upgrade at the top', () => {
    const pro = denied(
      decideEntitlement(resolved('pro'), 'aiWeeklyMessageLimit', { used: 70 })
    );
    expect(pro.upgrade?.planId).toBe('max');
    const max = denied(
      decideEntitlement(resolved('max'), 'aiWeeklyMessageLimit', { used: 250 })
    );
    expect(max.upgrade).toEqual({
      eligible: false,
      planId: null,
      routeRef: null,
    });
  });

  it('treats a null retouch limit as no access, not unlimited', () => {
    const verdict = denied(
      decideEntitlement(resolved('free'), 'aiRetouchDailyLimit', { used: 0 })
    );
    expect(verdict.code).toBe('ENTITLEMENT_REQUIRED');
    expect(verdict.upgrade?.planId).toBe('pro');
  });
});

describe('presentDenial', () => {
  const verdict = denied(
    decideEntitlement(resolved('free'), 'canAccessMerchCreation')
  );

  it('gives api and mcp a 402 with the shared error body', () => {
    const api = presentDenial(verdict, 'api');
    expect(api).toMatchObject({
      status: 402,
      body: {
        error: {
          code: 'ENTITLEMENT_REQUIRED',
          gate: 'canAccessMerchCreation',
          retryable: false,
          upgrade: { eligible: true, planId: 'pro' },
        },
      },
    });
    expect(presentDenial(verdict, 'mcp')).toMatchObject({ status: 402 });
  });

  it('gives the cli one plain line with an upgrade hint', () => {
    const cli = presentDenial(verdict, 'cli');
    if (cli.surface !== 'cli') throw new Error('cli');
    expect(cli.text).toMatch(
      /Merch creation is part of .+\. Run `jovie upgrade`/u
    );
    expect(cli.text).not.toContain('\n');
  });

  it('gives chat the locked tool payload tool-ui already renders', () => {
    const chat = presentDenial(verdict, 'chat');
    expect(chat).toMatchObject({
      payload: {
        success: true,
        locked: true,
        gate: 'canAccessMerchCreation',
        plan_required: 'pro',
      },
    });
  });

  it('hides paywalls from fans', () => {
    expect(presentDenial(verdict, 'public-profile')).toEqual({
      surface: 'public-profile',
      kind: 'hidden',
    });
    expect(presentDenial(verdict, 'email')).toEqual({
      surface: 'email',
      kind: 'hidden',
    });
  });

  it('returns 429 at the top plan and 503 when billing is unverified', () => {
    const top = denied(
      decideEntitlement(resolved('max'), 'aiWeeklyMessageLimit', { used: 250 })
    );
    expect(presentDenial(top, 'api')).toMatchObject({ status: 429 });
    const unverified = denied(
      decideEntitlement(
        resolved('free', { billingVerification: 'unavailable' }),
        'canAccessMerchCreation'
      )
    );
    expect(presentDenial(unverified, 'api')).toMatchObject({ status: 503 });
  });

  it('emits one denial signal shape for every surface', () => {
    expect(
      toDenialSignal(verdict, { surface: 'cli', plan: 'free', userId: 'u1' })
    ).toMatchObject({
      gate: 'canAccessMerchCreation',
      surface: 'cli',
      code: 'ENTITLEMENT_REQUIRED',
      planRequired: 'pro',
      currentPlan: 'free',
    });
  });
});

describe('FEATURE_CATALOG', () => {
  const registryKeys = [
    ...Object.keys(ENTITLEMENT_REGISTRY.free.booleans),
    ...Object.keys(ENTITLEMENT_REGISTRY.free.limits),
  ] as EntitlementKey[];

  it('answers the decision tree for every registry key exactly once', () => {
    const keyed = FEATURE_CATALOG.flatMap(f => (f.key ? [f.key] : []));
    expect([...keyed].sort()).toEqual([...registryKeys].sort());
  });

  it('has unique ids and a debt note on anything not enforced', () => {
    const ids = FEATURE_CATALOG.map(f => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const feature of FEATURE_CATALOG) {
      if (
        feature.status === 'partial' ||
        feature.status === 'ungated' ||
        feature.status === 'ui-only'
      ) {
        expect(feature.debt, feature.id).toBeTruthy();
      }
      if (feature.audience === 'fan-facing') {
        expect(feature.kind, feature.id).toBe('feature');
      }
    }
  });

  it('only lists enforced surfaces that also expose the feature', () => {
    for (const feature of FEATURE_CATALOG) {
      for (const surface of feature.enforcedOn) {
        expect(feature.exposedOn, `${feature.id} ${surface}`).toContain(
          surface
        );
      }
    }
  });
});
