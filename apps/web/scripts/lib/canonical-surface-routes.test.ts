import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { CANONICAL_SURFACES } from '@/lib/canonical-surfaces';
import {
  findUnrenderedCanonicalSurfaces,
  importSpecifiers,
} from './canonical-surface-routes';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true })));
});

async function fixture(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'jovie-canonical-routes-'));
  roots.push(root);
  for (const [path, source] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), source);
  }
  return root;
}

describe('canonical surface route claims (signed-in audit TRU-01)', () => {
  it('every canonical surface names a component its live route renders', () => {
    // The screenshot catalog and investor exports trust these claims. A
    // component that only a /demo page imports is not a shipped surface.
    expect(
      findUnrenderedCanonicalSurfaces(webRoot, CANONICAL_SURFACES)
    ).toEqual([]);
  });

  it('flags a component that exists on disk but no route imports', async () => {
    const root = await fixture({
      'app/app/settings/page.tsx':
        "import { Shown } from '@/components/features/Shown';\nexport default Shown;\n",
      'components/features/Shown.tsx': 'export const Shown = () => null;\n',
      'components/features/DemoOnly.tsx':
        'export const DemoOnly = () => null;\n',
    });

    expect(
      findUnrenderedCanonicalSurfaces(root, [
        {
          id: 'shown',
          routeOwner: 'app/app/settings/page.tsx -> Shown',
          sourceComponent: 'features/Shown.tsx -> Shown',
        },
        {
          id: 'demo-only',
          routeOwner: 'app/app/settings/page.tsx -> Shown',
          sourceComponent: 'features/DemoOnly.tsx -> DemoOnly',
        },
      ])
    ).toEqual([
      'demo-only: components/features/DemoOnly.tsx is not rendered by app/app/settings/page.tsx (no import path from the route to the component)',
    ]);
  });

  it('follows relative, aliased and lazy imports but not type-only ones', async () => {
    const root = await fixture({
      'app/app/x/page.tsx':
        "import type { Typed } from '@/features/Typed';\nconst Lazy = () => import('./Lazy');\nexport default Lazy;\n",
      'app/app/x/Lazy.tsx': "export { Deep } from '@/features/Deep';\n",
      'components/features/Deep.tsx': 'export const Deep = () => null;\n',
      'components/features/Typed.tsx': 'export type Typed = string;\n',
    });

    expect(
      findUnrenderedCanonicalSurfaces(root, [
        {
          id: 'deep',
          routeOwner: 'app/app/x/page.tsx -> Lazy',
          sourceComponent: 'features/Deep.tsx -> Deep',
        },
        {
          id: 'typed',
          routeOwner: 'app/app/x/page.tsx -> Lazy',
          sourceComponent: 'features/Typed.tsx -> Typed',
        },
      ])
    ).toEqual([
      'typed: components/features/Typed.tsx is not rendered by app/app/x/page.tsx (no import path from the route to the component)',
    ]);
  });

  it('reports a claim whose files do not exist', async () => {
    const root = await fixture({ 'app/app/x/page.tsx': 'export default 1;\n' });
    expect(
      findUnrenderedCanonicalSurfaces(root, [
        {
          id: 'missing',
          routeOwner: 'app/app/x/page.tsx -> X',
          sourceComponent: 'features/Nope -> Nope',
        },
      ])
    ).toEqual([
      'missing: sourceComponent features/Nope -> Nope does not resolve to a file',
    ]);
  });

  it('reads value, re-export and dynamic import specifiers', () => {
    expect(
      importSpecifiers(
        "import a from './a';\nimport type { B } from './b';\nexport * from './c';\nconst d = import('./d');\nimport './e.css';\n"
      ).sort()
    ).toEqual(['./a', './c', './d', './e.css']);
  });
});
