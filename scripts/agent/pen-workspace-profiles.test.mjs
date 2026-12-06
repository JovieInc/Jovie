// ci-lane: script-contract-node group=pen-registry-audit
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  activeProfiles,
  assertWritableProfile,
} from './pen-workspace-profiles.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const locks = JSON.parse(
  readFileSync(join(HERE, 'pen-workspace-locks.json'), 'utf8')
);

test('exactly one active canonical profile: jovie-canonical', () => {
  assert.deepEqual(activeProfiles(locks), ['jovie-canonical']);
  assert.equal(locks.default_profile, 'jovie-canonical');
  assert.match(
    locks.profiles['jovie-canonical'].canonical_path,
    /jovie-homepage-live\.pen$/
  );
});

test('superseded profiles point at the canonical one and are read-only', () => {
  for (const [name, profile] of Object.entries(locks.profiles)) {
    if (name === 'jovie-canonical') continue;
    assert.equal(profile.status, 'superseded', name);
    assert.equal(profile.superseded_by, 'jovie-canonical', name);
    assert.ok(profile.canonical_path, `${name} keeps its path as evidence`);
    assert.throws(() => assertWritableProfile(name, profile), /read-only/);
  }
  assert.ok(
    locks.profiles['jovie-canonical'].read_only_paths.length >= 2,
    'old files are read-only evidence of the canonical profile'
  );
});

test('write-path CLI rejects a superseded profile', () => {
  const run = spawnSync(
    process.execPath,
    [
      join(HERE, 'pen-live-canvas-persist.mjs'),
      '--phase',
      'attach',
      '--profile',
      'jovie-founder-design-studio',
    ],
    { encoding: 'utf8' }
  );
  assert.notEqual(run.status, 0);
  assert.match(run.stdout, /superseded/);
});
