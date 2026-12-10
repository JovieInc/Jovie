import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { routeChangedFiles } from '../../.github/scripts/pr-visual-capture-surfaces.mjs';
import {
  BASELINE_PATH,
  compare,
  UNSUPPORTED,
  unsupportedSurfaces,
} from './visual-surface-ratchet.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const read = file => {
  try {
    return readFileSync(resolve(ROOT, file), 'utf8');
  } catch {
    return null;
  }
};

test('flags a UI file the router cannot route', () => {
  const unregistered =
    'apps/web/components/features/feature-flags/NotRegisteredYet.tsx';
  assert.deepEqual(unsupportedSurfaces([unregistered]), {
    [unregistered]: UNSUPPORTED,
  });
});

// The defect this gate exists for: before the fix, the flag register and the
// two modules it reads routed to unsupported-surface, so the fail-closed
// Rendered UI gate rejected every change to them (JOV-16988).
test('passes a UI file with a registered capture surface', () => {
  for (const file of [
    'apps/web/components/features/feature-flags/FlagStatusRegister.tsx',
    'apps/web/components/features/feature-flags/FlagStatusRegister.stories.tsx',
    'apps/web/lib/flags/flag-status.ts',
    'apps/web/lib/flags/code-flag-conditions.ts',
  ])
    assert.deepEqual(unsupportedSurfaces([file]), {}, file);
});

test('a non-rendering declaration is the other way out', () => {
  // Listed in pr-visual-non-rendering-files.mjs, so the router drops it before
  // buying a capture it could not use.
  const declared = 'apps/web/lib/creator-documents/domain.ts';
  assert.deepEqual(unsupportedSurfaces([declared]), {});
});

test('deliberate-red: a new unrouted surface is a violation', () => {
  const fresh = 'apps/web/components/features/new-area/NewPanel.tsx';
  const { violating, shrinkable } = compare(
    { [fresh]: UNSUPPORTED },
    { files: {} }
  );
  assert.deepEqual(violating, [fresh]);
  assert.deepEqual(shrinkable, []);
});

test('a file that gains a surface is shrinkable, not a violation', () => {
  const grown =
    'apps/web/components/features/feature-flags/FlagStatusRegister.tsx';
  const { violating, shrinkable } = compare(
    {},
    { files: { [grown]: UNSUPPORTED } }
  );
  assert.deepEqual(violating, []);
  assert.deepEqual(shrinkable, [grown]);
});

test('the checked-in ledger is real and shrink-only in shape', () => {
  const baseline = JSON.parse(read(BASELINE_PATH) ?? '{}');
  assert.equal(baseline.schema, 'jovie-visual-surface-ratchet-baseline/v1');
  const files = Object.keys(baseline.files ?? {});
  assert.ok(files.length > 0, 'ledger names today’s unrouted surfaces');
  for (const file of files) {
    assert.equal(baseline.files[file], UNSUPPORTED, file);
    assert.match(file, /^apps\/web\/(?:components\/features|lib)\//u);
    assert.match(file, /\.tsx$/u);
    assert.doesNotMatch(file, /\.(?:test|spec|stories?)\.|\.test-helpers\./u);
  }
});

// A ledger row that the router now routes is stale: left alone it would hide
// the next regression on that exact path.
test('no ledger entry routes to a surface any more', () => {
  const baseline = JSON.parse(read(BASELINE_PATH) ?? '{}');
  const stale = Object.keys(baseline.files ?? {}).filter(
    file => routeChangedFiles([file]).missingCoverage === undefined
  );
  assert.deepEqual(stale, []);
});
