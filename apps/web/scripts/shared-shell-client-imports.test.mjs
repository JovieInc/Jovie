import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'vitest';
import { findSharedShellClientImports } from './shared-shell-client-imports.mjs';

function fixture(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'shared-shell-client-imports-'));
  t.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, content] of Object.entries({
    'tsconfig.json': '{"compilerOptions":{"paths":{"@/*":["./*"]}}}',
    'app/shared/Select.tsx': `
      'use client';
      export default function Select() { return <select />; }
    `,
    'app/shared/index.ts': `export { default as TabSelect } from './Select';`,
    'app/room/page.tsx': `
      import Shell from '@/app/shared/Shell';
      export default function Room() { return <Shell />; }
    `,
    ...files,
  })) {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return root;
}

const activityWithTabs = `
  import Shell from '../shared/Shell';
  export default function Activity() { return <Shell tabs />; }
`;

describe('shared shell client imports', () => {
  test('flags an optional client control in a shell shared by two pages', t => {
    const root = fixture(t, {
      'app/activity/page.tsx': activityWithTabs,
      'app/shared/Shell.tsx': `
      import Select from './Select';
      export default function Shell({ tabs }) {
        return <main>{tabs && <Select />}</main>;
      }
    `,
    });

    assert.deepEqual(findSharedShellClientImports(root), [
      {
        file: 'app/shared/Shell.tsx',
        line: 2,
        binding: 'Select',
        specifier: './Select',
        pages: ['app/activity/page.tsx', 'app/room/page.tsx'],
      },
    ]);
  });

  test('follows named client re-exports through a local barrel', t => {
    const root = fixture(t, {
      'app/activity/page.tsx': activityWithTabs,
      'app/shared/Shell.tsx': `
      import { TabSelect as Select } from './index';
      export default function Shell({ tabs }) {
        return <main>{tabs ? <Select /> : null}</main>;
      }
    `,
    });

    assert.equal(findSharedShellClientImports(root)[0]?.binding, 'Select');
  });

  test('allows the route to import the control directly and pass it into the shell', t => {
    const root = fixture(t, {
      'app/activity/page.tsx': `
      import Shell from '../shared/Shell';
      import Select from '../shared/Select';
      export default function Activity() { return <Shell tabs={<Select />} />; }
    `,
      'app/shared/Shell.tsx': `
      export default function Shell({ tabs }) { return <main>{tabs}</main>; }
    `,
    });

    assert.deepEqual(findSharedShellClientImports(root), []);
  });

  test('allows client components rendered unconditionally by the shared shell', t => {
    const root = fixture(t, {
      'app/activity/page.tsx': activityWithTabs,
      'app/shared/Shell.tsx': `
      import Select from './Select';
      export default function Shell() { return <main><Select /></main>; }
    `,
    });

    assert.deepEqual(findSharedShellClientImports(root), []);
  });

  test('type-only imports do not make a shell shared', t => {
    const root = fixture(t, {
      'app/activity/page.tsx': `
      import type Shell from '../shared/Shell';
      export default function Activity() { return <main />; }
    `,
      'app/shared/Shell.tsx': `
      import Select from './Select';
      export default function Shell({ tabs }) {
        return <main>{tabs && <Select />}</main>;
      }
    `,
    });

    assert.deepEqual(findSharedShellClientImports(root), []);
  });
});
