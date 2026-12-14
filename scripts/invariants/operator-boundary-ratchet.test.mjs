import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compare,
  countSource,
  isOperatorPath,
  isScanned,
  resolveSpecifier,
  scan,
  shrink,
} from './operator-boundary-ratchet.mjs';

const FILE = 'apps/web/lib/billing/plan.ts';
const SAMPLE = [
  "import { a } from '@/lib/ovie/summer-failure';",
  "import type { B } from '@/components/features/admin/table/B';",
  "import { C } from '@/features/admin/table';",
  "export { d } from '../ovie/control';",
  "import { e } from '@/app/api/admin/users/route';",
  "import { ok } from '@/lib/admin/roles';",
  "import { fine } from '@/lib/billing/stripe';",
  "const lazy = () => import('@/lib/ovie/mcp/runtime-store');",
  "const text = '@/lib/ovie/not-an-import';",
].join('\n');

test('counts import, re-export, type and dynamic edges into operator trees', () => {
  assert.equal(countSource(SAMPLE, FILE), 6);
});

test('resolves aliases and relative specifiers', () => {
  assert.deepEqual(resolveSpecifier('@/features/admin/table', FILE), [
    'components/features/admin/table',
    'features/admin/table',
  ]);
  assert.deepEqual(resolveSpecifier('../ovie/control', FILE), [
    'lib/ovie/control',
  ]);
  assert.deepEqual(resolveSpecifier('react', FILE), []);
  assert.equal(isOperatorPath('app/app/(shell)/admin/page'), true);
  assert.equal(isOperatorPath('lib/ovieish/x'), false);
});

test('scope is apps/web customer code, not operator trees, tests or stories', () => {
  assert.equal(isScanned('apps/web/app/api/chat/route.ts'), true);
  assert.equal(isScanned('apps/web/lib/ovie/control.ts'), false);
  assert.equal(
    isScanned('apps/web/components/features/admin/table/A.tsx'),
    false
  );
  assert.equal(isScanned('apps/web/app/api/admin/users/route.ts'), false);
  assert.equal(isScanned('apps/web/app/api/chat/route.test.ts'), false);
  assert.equal(isScanned('apps/web/components/A.stories.tsx'), false);
  assert.equal(isScanned('apps/ovie/proxy.ts'), false);
});

test('scan keys counts by file and skips files without edges', () => {
  const files = {
    [FILE]: SAMPLE,
    'apps/web/lib/other.ts': "import x from '@/lib/billing/stripe';",
  };
  assert.deepEqual(
    scan(Object.keys(files), f => files[f]),
    { [FILE]: 6 }
  );
});

test('a new edge fails; a drop is shrinkable and never grows the ledger', () => {
  const baseline = { total: 3, files: { 'apps/web/lib/a.ts': 3 } };
  assert.equal(
    compare({ 'apps/web/lib/a.ts': 3, 'apps/web/lib/c.ts': 1 }, baseline)
      .violations.length,
    2
  );
  const down = { 'apps/web/lib/a.ts': 1 };
  assert.deepEqual(compare(down, baseline).violations, []);
  assert.equal(compare(down, baseline).shrinkable.length, 1);
  assert.deepEqual(
    shrink({ ...down, 'apps/web/lib/c.ts': 4 }, baseline).files,
    {
      'apps/web/lib/a.ts': 1,
    }
  );
});
