import assert from 'node:assert/strict';
import test from 'node:test';
import { readInvariantRegistry } from './registry.mjs';
import { validateSharedCiPinPolicy } from './shared-ci-pin.mjs';

test('shared-ci-pin policy holds on this checkout', () => {
  const registry = readInvariantRegistry();
  assert.deepEqual(validateSharedCiPinPolicy(registry), []);
});

test('deliberate red: rejects company-guards without pin-drift-gate', () => {
  const registry = readInvariantRegistry();
  const companyGuardsYaml =
    '# ci-ref: ' +
    'a'.repeat(40) +
    '\nrun: node scripts/company-guards/other.mjs\n';
  const errors = validateSharedCiPinPolicy(registry, { companyGuardsYaml });
  assert.ok(errors.some(e => e.includes('pin-drift-gate')));
});
