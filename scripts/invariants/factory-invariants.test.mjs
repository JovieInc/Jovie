import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  FACTORY_BASELINE,
  FACTORY_INVARIANT_ID,
  isAllowlistedInstructionAuthor,
  validateFactoryInvariants,
} from './factory-invariants.mjs';
import { readInvariantRegistry } from './registry.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function checkoutOptions(overrides = {}) {
  return {
    root: ROOT,
    rulesetYaml: readFileSync(
      join(ROOT, '.github/rulesets/branch-protection.yml'),
      'utf8'
    ),
    releaseYaml: readFileSync(
      join(ROOT, '.github/workflows/production-release.yml'),
      'utf8'
    ),
    controllerYaml: readFileSync(
      join(ROOT, '.github/workflows/production-controller.yml'),
      'utf8'
    ),
    sourceValidationYaml: readFileSync(
      join(ROOT, '.github/workflows/source-validation.yml'),
      'utf8'
    ),
    spendPolicy: JSON.parse(
      readFileSync(join(ROOT, '.github/vercel-on-demand-policy.json'), 'utf8')
    ),
    codeowners: readFileSync(join(ROOT, '.github/CODEOWNERS'), 'utf8'),
    changedPaths: [],
    deletedPaths: [],
    headRefName: 'cursor/factory-invariant-checks-7389',
    existingProtectedPaths: new Set(['.github/CODEOWNERS']),
    ...overrides,
  };
}

test('factory invariants hold on this checkout', () => {
  const registry = readInvariantRegistry();
  assert.equal(
    registry.invariants.some(item => item.id === FACTORY_INVARIANT_ID),
    true
  );
  assert.deepEqual(validateFactoryInvariants(registry, checkoutOptions()), []);
});

test('deliberate red: rejects agent PR that edits CODEOWNERS', () => {
  const registry = readInvariantRegistry();
  const errors = validateFactoryInvariants(
    registry,
    checkoutOptions({
      changedPaths: ['.github/CODEOWNERS'],
    })
  );
  assert.ok(errors.some(error => error.includes('path-guard')));
});

test('deliberate red: rejects raising merge-queue batch size', () => {
  const registry = readInvariantRegistry();
  const rulesetYaml = checkoutOptions().rulesetYaml.replace(
    'max_entries_to_merge: 10',
    'max_entries_to_merge: 11'
  );
  const errors = validateFactoryInvariants(
    registry,
    checkoutOptions({ rulesetYaml, headRefName: 'docs/human-edit' })
  );
  assert.ok(errors.some(error => error.includes('max_entries_to_merge')));
});

test('deliberate red: rejects raising the spend cap', () => {
  const registry = readInvariantRegistry();
  const errors = validateFactoryInvariants(
    registry,
    checkoutOptions({
      headRefName: 'docs/human-edit',
      spendPolicy: {
        ...checkoutOptions().spendPolicy,
        hardCapUsd: FACTORY_BASELINE.spendCap.hardCapUsd + 1,
      },
    })
  );
  assert.ok(errors.some(error => error.includes('spend-cap')));
});

test('deliberate red: rejects dropping the merge_queue rule', () => {
  const registry = readInvariantRegistry();
  const rulesetYaml = checkoutOptions().rulesetYaml.replace(
    "type: 'merge_queue'",
    "type: 'merge_queue_removed'"
  );
  const errors = validateFactoryInvariants(
    registry,
    checkoutOptions({ rulesetYaml, headRefName: 'docs/human-edit' })
  );
  assert.ok(errors.some(error => error.includes('merge_queue')));
});

test('deliberate red: rejects removing a required status context', () => {
  const registry = readInvariantRegistry();
  const rulesetYaml = checkoutOptions().rulesetYaml.replace(
    "context: 'PR Ready'",
    "context: 'PR Ready Removed'"
  );
  const errors = validateFactoryInvariants(
    registry,
    checkoutOptions({ rulesetYaml, headRefName: 'docs/human-edit' })
  );
  assert.ok(errors.some(error => error.includes('PR Ready')));
});

test('allows shrinking merge-queue batch size below the baseline', () => {
  const registry = readInvariantRegistry();
  const rulesetYaml = checkoutOptions().rulesetYaml.replace(
    'max_entries_to_merge: 10',
    'max_entries_to_merge: 3'
  );
  assert.deepEqual(
    validateFactoryInvariants(
      registry,
      checkoutOptions({ rulesetYaml, headRefName: 'docs/human-edit' })
    ),
    []
  );
});

test('human PR may edit .github check files', () => {
  const registry = readInvariantRegistry();
  assert.deepEqual(
    validateFactoryInvariants(
      registry,
      checkoutOptions({
        headRefName: 'docs/human-edit',
        changedPaths: ['.github/CODEOWNERS'],
      })
    ),
    []
  );
});

test('deliberate red: rejects agent PR that edits quarantine, pricing, locked copy, or messaging', () => {
  const registry = readInvariantRegistry();
  for (const path of [
    'apps/web/tests/quarantine.json',
    'apps/web/lib/config/plan-prices.ts',
    'apps/web/lib/stripe/checkout-sessions.ts',
    'apps/web/data/homepageCopy.ts',
    'apps/web/data/artistNotificationsCopy.ts',
    'apps/web/lib/notifications/templates/release-day-sms.ts',
  ]) {
    const errors = validateFactoryInvariants(
      registry,
      checkoutOptions({ changedPaths: [path] })
    );
    assert.ok(
      errors.some(error => error.includes('hard-lock')),
      path
    );
  }
});

test('deliberate red: rejects agent PR that deletes a test file', () => {
  const registry = readInvariantRegistry();
  const errors = validateFactoryInvariants(
    registry,
    checkoutOptions({
      changedPaths: ['apps/web/tests/quarantine.json'],
      deletedPaths: ['scripts/invariants/factory-invariants.test.mjs'],
    })
  );
  assert.ok(errors.some(error => error.includes('cannot delete test file')));
});

test('deliberate red: rejects an agent APPROVE on a hard-lock PR', () => {
  const registry = readInvariantRegistry();
  const errors = validateFactoryInvariants(
    registry,
    checkoutOptions({
      headRefName: 'docs/human-edit',
      changedPaths: ['apps/web/lib/config/pricing.ts'],
      reviews: [
        {
          state: 'APPROVED',
          user: { login: 'cursor[bot]', type: 'Bot' },
        },
      ],
    })
  );
  assert.ok(errors.some(error => error.includes('agent APPROVE')));
});

test('human PR may edit a hard-lock surface', () => {
  const registry = readInvariantRegistry();
  assert.deepEqual(
    validateFactoryInvariants(
      registry,
      checkoutOptions({
        headRefName: 'docs/human-edit',
        changedPaths: ['apps/web/lib/config/pricing.ts'],
      })
    ),
    []
  );
});

test('untrusted GitHub authors cannot instruct agents; Linear and allowlisted authors can', () => {
  assert.equal(
    isAllowlistedInstructionAuthor({ source: 'linear', login: 'anyone' }),
    true
  );
  assert.equal(
    isAllowlistedInstructionAuthor({
      source: 'github',
      login: 'itstimwhite',
    }),
    true
  );
  assert.equal(
    isAllowlistedInstructionAuthor({
      source: 'github',
      login: 'random-user',
    }),
    false
  );
});

test('deliberate red: rejects a new unguarded instruction workflow', () => {
  const registry = readInvariantRegistry();
  const errors = validateFactoryInvariants(
    registry,
    checkoutOptions({
      headRefName: 'docs/human-edit',
      unguardedInstructionWorkflows: [
        'lane-fix-relay.yml',
        'public-comment-dispatch.yml',
      ],
    })
  );
  assert.ok(
    errors.some(error => error.includes('public-comment-dispatch.yml'))
  );
});
