import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addedEscapesInPatch,
  checkDeliberateTechDebt,
  disclosureComplete,
  isSharedTechDebtPath,
  readTechDebtLinear,
  readTechDebtPayoff,
  TECH_DEBT_LABEL,
} from './deliberate-tech-debt-gate.mjs';

test('shared path detector covers lib and scripts', () => {
  assert.ok(isSharedTechDebtPath('apps/web/lib/db/client.ts'));
  assert.ok(isSharedTechDebtPath('scripts/foo.mjs'));
  assert.ok(isSharedTechDebtPath('packages/ui/atoms/Button.tsx'));
  assert.ok(!isSharedTechDebtPath('apps/web/app/page.tsx'));
});

test('addedEscapesInPatch detects new suppressions only on + lines', () => {
  const patch = [
    '--- a/apps/web/lib/x.ts',
    '+++ b/apps/web/lib/x.ts',
    '+// @ts-expect-error legacy',
    '-// @ts-expect-error legacy',
  ].join('\n');
  assert.equal(addedEscapesInPatch(patch), true);
  assert.equal(addedEscapesInPatch('-// @ts-expect-error\n'), false);
});

test('body markers parse linear id and payoff date', () => {
  const body = 'tech-debt-linear: JOV-17157\ntech-debt-payoff: 2026-12-31\n';
  assert.equal(readTechDebtLinear(body), 'JOV-17157');
  assert.equal(readTechDebtPayoff(body), '2026-12-31');
});

test('disclosureComplete requires label, linear, and payoff', () => {
  const body = 'tech-debt-linear: JOV-1\ntech-debt-payoff: 2026-01-01\n';
  assert.equal(
    disclosureComplete({ labels: [TECH_DEBT_LABEL], body, changed: [] }),
    true
  );
  assert.equal(disclosureComplete({ labels: [], body, changed: [] }), false);
});

test('checkDeliberateTechDebt fails closed without disclosure', () => {
  const result = checkDeliberateTechDebt({
    eventName: 'pull_request',
    body: '',
    labels: [],
    offending: ['apps/web/lib/sample.ts'],
    changed: ['apps/web/lib/sample.ts'],
  });
  assert.equal(result.code, 1);
  assert.match(result.reason, /deliberate-tech-debt-gate/);
});

test('checkDeliberateTechDebt passes with full disclosure', () => {
  const body = 'tech-debt-linear: JOV-99\ntech-debt-payoff: 2026-06-01\n';
  const result = checkDeliberateTechDebt({
    eventName: 'pull_request',
    body,
    labels: [TECH_DEBT_LABEL],
    offending: ['scripts/foo.mjs'],
    changed: ['scripts/foo.mjs'],
  });
  assert.equal(result.code, 0);
});
