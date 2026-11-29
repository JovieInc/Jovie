import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  apiLiterals,
  STEP_SCOPE_FILE,
  STEP_SCOPE_SCHEMA,
  touchedSteps,
} from '../golden-path-step-scope.mjs';
import { SURFACE_IDS } from '../prod-cert.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');

const BASE = {
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'apps/web/app/layout.tsx':
    'export default function Root({ children }) { return children; }\n',
  'apps/web/app/page.tsx':
    "import { Hero } from '@/components/Hero';\nexport default function Page() { return Hero(); }\n",
};

/** A tree on disk, not a git repo: two steps, one page each. */
function tree(files) {
  const dir = mkdtempSync(join(tmpdir(), 'golden-path-api-'));
  const all = {
    ...BASE,
    [STEP_SCOPE_FILE]: JSON.stringify({
      schema: STEP_SCOPE_SCHEMA,
      steps: Object.fromEntries(
        SURFACE_IDS.map(id => [
          id,
          {
            screens:
              id === 'landing' ? ['home'] : id === 'checkout' ? ['pay'] : [],
            pages: [],
            routes: [],
          },
        ])
      ),
      global: { entries: [], files: ['pnpm-lock.yaml'], prefixes: [] },
      producers: { entries: [] },
    }),
    'docs/design-system/cert-screens.json': JSON.stringify({
      screens: {
        home: { page: 'apps/web/app/page.tsx' },
        pay: { page: 'apps/web/app/pay/page.tsx' },
      },
    }),
    ...files,
  };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

describe('API routes a step fetches by URL', () => {
  const dirs = [];
  const scoped = files => {
    const dir = tree(files);
    dirs.push(dir);
    return dir;
  };
  afterAll(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  });
  const touched = (dir, path) =>
    touchedSteps([path], [dir], { configRoot: dir }).steps;

  const files = {
    'apps/web/components/Hero.tsx':
      "export const Hero = () => fetch('/api/hero/view', { method: 'POST' });\n",
    'apps/web/app/pay/page.tsx':
      'import { Pay } from "@/components/Pay";\nexport default function P() { return Pay(); }\n',
    'apps/web/components/Pay.tsx':
      'export const Pay = id => fetch(`/api/tips/${id}/checkout?x=1`);\n',
    'apps/web/app/api/hero/view/route.ts':
      "import { count } from '@/lib/hero/count';\nexport const POST = () => count();\n",
    'apps/web/lib/hero/count.ts': 'export const count = () => 1;\n',
    'apps/web/app/api/tips/[id]/checkout/route.ts':
      'export const GET = () => 1;\n',
    'apps/web/app/api/unused/route.ts': 'export const GET = () => 1;\n',
    'apps/web/lib/guard.ts':
      "export const isApi = p => p.startsWith('/api/unused/');\n",
  };

  it('maps a route to the step whose code fetches its URL', () => {
    const dir = scoped(files);
    expect(touched(dir, 'apps/web/app/api/hero/view/route.ts')).toEqual([
      'landing',
    ]);
    expect(touched(dir, 'apps/web/lib/hero/count.ts')).toEqual(['landing']);
  });

  it('matches a template literal hole to a dynamic route segment', () => {
    const dir = scoped(files);
    expect(
      touched(dir, 'apps/web/app/api/tips/[id]/checkout/route.ts')
    ).toEqual(['checkout']);
  });

  it('does not map a route nothing fetches, or a startsWith guard', () => {
    const dir = scoped(files);
    expect(touched(dir, 'apps/web/app/api/unused/route.ts')).toEqual([]);
  });

  it('follows a route that fetches another route', () => {
    const dir = scoped({
      ...files,
      'apps/web/app/api/hero/view/route.ts':
        "export const POST = () => fetch('/api/unused');\n",
    });
    expect(touched(dir, 'apps/web/app/api/unused/route.ts')).toEqual([
      'landing',
    ]);
  });

  it('reads literals: holes are wildcards, a bare /api/ is a guard', () => {
    expect(
      apiLiterals(
        "a('/api/x/y'); b(`/api/x/${i}/z`); c('/api/'); d('/api/p/' + n)"
      )
    ).toEqual([
      { segments: ['x', 'y'], prefix: false },
      { segments: ['x', '*', 'z'], prefix: false },
      { segments: ['p'], prefix: true },
    ]);
  });
});

describe('seeded breaks s13b and s13c on the real tree', () => {
  const real = path =>
    touchedSteps([path], [REPO_ROOT], { configRoot: REPO_ROOT });

  // s13c: app/api/profile/view/route.ts POST throws. ProfileViewTracker, in
  // the public profile page, posts to /api/profile/view. It used to map to no
  // step, so every earlier pass was carried.
  it('s13c: a broken /api/profile/view re-certifies public-profile', () => {
    const result = real('apps/web/app/api/profile/view/route.ts');
    expect(result.all).toBe(false);
    expect(result.steps).toContain('public-profile');
  });

  // The public profile's tip checkout (PayView) posts to this route.
  it('a broken /api/tips/create-checkout re-certifies public-profile', () => {
    const result = real('apps/web/app/api/tips/create-checkout/route.ts');
    expect(result.steps).toContain('public-profile');
  });

  // s13b: the seed edited components/organisms/AuthShell.tsx, which is the
  // app shell's component (AuthShellWrapper, chat). The sign-in and sign-up
  // pages render components/features/auth/AuthShell.tsx instead.
  it('s13b: the AuthShell the sign-in page renders re-certifies signup-signin', () => {
    const result = real('apps/web/components/features/auth/AuthShell.tsx');
    expect(result.steps).toContain('signup-signin');
  });

  it('s13b: organisms/AuthShell.tsx is reachable from chat and not from sign-in', () => {
    const result = real('apps/web/components/organisms/AuthShell.tsx');
    expect(result.steps).toContain('chat');
    expect(result.steps).not.toContain('signup-signin');
  });
});
