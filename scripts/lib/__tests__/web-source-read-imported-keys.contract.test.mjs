import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import {
  importedPathKeys,
  selectSourceReadTests,
} from '../web-source-read-tests.mjs';

const CHECKOUT =
  'apps/web/app/onboarding/checkout/OnboardingCheckoutClient.tsx';
const CLAIMS_TEST = 'apps/web/data/product-truth/golden-path-claims.test.ts';

test('a checkout copy change selects the golden-path claim audit that reads it', () => {
  // #29551 passed PR CI and left the queue on this test: it reads every
  // source file golden-path-claims.ts lists, and names none of them itself.
  assert.ok(selectSourceReadTests([CHECKOUT]).includes(CLAIMS_TEST));
});

function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'source-read-imports-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(root, dirname(path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}

const TEST = 'apps/web/data/inventory.test.ts';

test('a direct relative import contributes the file paths it lists, not its directories', t => {
  const root = fixture(t, {
    [TEST]: [
      "import { readFileSync } from 'node:fs';",
      "import { INVENTORY } from './inventory';",
      "import { helper } from './other.test';",
    ].join('\n'),
    'apps/web/data/inventory.ts': [
      "export const INVENTORY = ['apps/web/app/start/page.tsx'];",
      "export const ROOT = 'apps/web/components';",
      "import { deeper } from './deeper';",
    ].join('\n'),
    'apps/web/data/deeper.ts':
      "export const deeper = 'apps/web/app/deep/page.tsx';",
    'apps/web/data/other.test.ts':
      "export const helper = 'apps/web/app/other/page.tsx';",
  });
  const select = changed =>
    selectSourceReadTests(changed, { root, tests: [TEST] });
  assert.deepEqual(
    [
      ...importedPathKeys(
        root,
        TEST,
        "import { INVENTORY } from './inventory';"
      ),
    ],
    ['apps/web/app/start/page.tsx', 'app/start/page.tsx']
  );
  assert.deepEqual(select(['apps/web/app/start/page.tsx']), [TEST]);
  assert.deepEqual(select(['apps/web/components/Button.tsx']), []);
  assert.deepEqual(select(['apps/web/app/deep/page.tsx']), []);
  assert.deepEqual(select(['apps/web/app/other/page.tsx']), []);
});

test('a missing or out-of-tree import contributes nothing', t => {
  const root = fixture(t, {
    [TEST]:
      "import { a } from './missing';\nimport { b } from '../../../scripts/x';",
    'scripts/x.mjs': "export const b = 'apps/web/app/start/page.tsx';",
  });
  assert.deepEqual(
    [
      ...importedPathKeys(
        root,
        TEST,
        "import { a } from './missing';\nimport { b } from '../../../scripts/x';"
      ),
    ],
    []
  );
});
