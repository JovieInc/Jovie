import { describe, expect, it } from 'vitest';

import {
  countIn,
  scannable,
  tighten,
  violations,
} from '../../entitlement-gate-guard.mjs';

describe('entitlement-gate-guard', () => {
  it('counts raw plan comparisons and registry bypass helpers', () => {
    expect(countIn("if (user.plan === 'pro') return;")).toBe(1);
    expect(countIn('const ok = billing?.plan !== "max";')).toBe(1);
    expect(countIn("if ('growth' === plan) {}")).toBe(1);
    expect(
      countIn('if (isProPlan(plan) || hasAdvancedFeatures(plan)) {}')
    ).toBe(2);
    expect(countIn('const l = ENTITLEMENT_REGISTRY[plan].limits;')).toBe(1);
    expect(countIn('const l = ENTITLEMENT_REGISTRY.free.limits;')).toBe(1);
  });

  it('ignores comments, unrelated strings and the contract itself', () => {
    expect(countIn("// plan === 'pro' used to live here")).toBe(0);
    expect(countIn("const tab = mode === 'pro';")).toBe(0);
    expect(
      countIn('decideEntitlement(entitlements, "canExportContacts")')
    ).toBe(0);
    expect(countIn("const plan = 'pro';")).toBe(0);
  });

  it('scans apps/web source but never tests or the entitlements folder', () => {
    expect(scannable('apps/web/app/api/insights/route.ts')).toBe(true);
    expect(scannable('apps/web/components/x/Y.tsx')).toBe(true);
    expect(scannable('apps/web/lib/entitlements/server.ts')).toBe(false);
    expect(scannable('apps/web/lib/entitlements/registry.ts')).toBe(false);
    expect(scannable('apps/web/tests/unit/lib/a.test.ts')).toBe(false);
    expect(scannable('apps/web/components/x/Y.stories.tsx')).toBe(false);
    expect(scannable('packages/jovie-cli/src/cli.ts')).toBe(false);
  });

  it('flags growth and a new file, and only shrinks the ratchet', () => {
    expect(violations({ a: 2, b: 1 }, { a: 1 })).toEqual([
      { file: 'a', found: 2, allowed: 1 },
      { file: 'b', found: 1, allowed: 0 },
    ]);
    expect(tighten({ a: 1 }, { a: 3, b: 1 })).toEqual({ a: 1 });
    expect(tighten({ a: 5 }, { a: 3 })).toEqual({ a: 3 });
  });
});
