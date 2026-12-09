import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const locks = JSON.parse(
  readFileSync(join(root, 'scripts/agent/pen-workspace-locks.json'), 'utf8')
);
const manifest = JSON.parse(
  readFileSync(
    join(root, 'docs/design-system/design-conformance-manifest.json'),
    'utf8'
  )
);
const goldenPath = JSON.parse(
  readFileSync(join(root, 'docs/pen-stills/golden-path/manifest.json'), 'utf8')
);

test('design conformance manifest uses the active pen-workspace profile', () => {
  assert.equal(manifest.authority.profile, locks.default_profile);
  assert.equal(manifest.authority.profile, 'jovie-canonical');
  assert.match(manifest.authority.canonicalPath, /jovie-homepage-live\.pen$/);
});

test('golden-path manifest names the canonical pen file and profile', () => {
  assert.equal(goldenPath.penFile.profile, 'jovie-canonical');
  assert.match(goldenPath.penFile.name, /jovie-homepage-live\.pen/);
});
