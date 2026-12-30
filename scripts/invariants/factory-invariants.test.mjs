import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  FACTORY_BASELINE,
  FACTORY_INVARIANT_ID,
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
