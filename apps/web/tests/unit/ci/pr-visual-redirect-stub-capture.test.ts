import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../../../..');

async function loadModule<T>(relativePath: string): Promise<T> {
  return import(pathToFileURL(join(repoRoot, relativePath)).href) as Promise<T>;
}

function join(...parts: string[]) {
  return resolve(repoRoot, ...parts);
}

describe('redirect-stub visual capture routing', () => {
  it('routes InsightActions changes to Contacts Insights, not /app/insights', async () => {
    const { routeChangedFiles } = await loadModule<{
      routeChangedFiles: (files: string[]) => { routes: string[] };
    }>('.github/scripts/pr-visual-capture-surfaces.mjs');

    const file =
      'apps/web/components/features/dashboard/insights/InsightActions.tsx';
    const { routes } = routeChangedFiles([file]);
    expect(routes).toEqual(['/app/contacts?tab=insights']);
    expect(routes).not.toContain('/app/insights');
  }, 30_000);

  it('resolves the real /app/insights redirect stub via helper analysis', async () => {
    const { resolveRedirectStubCaptureTarget } = await loadModule<{
      resolveRedirectStubCaptureTarget: (
        pageFile: string,
        root: string
      ) => string | null;
    }>('.github/scripts/pr-visual-redirect-stub-capture.mjs');

    const page = 'apps/web/app/app/(shell)/insights/page.tsx';
    expect(resolveRedirectStubCaptureTarget(page, repoRoot)).toBe(
      '/app/contacts?tab=insights'
    );
  });

  it('resolves a synthetic static-literal redirect stub', async () => {
    const { resolveRedirectStubCaptureTarget } = await loadModule<{
      resolveRedirectStubCaptureTarget: (
        pageFile: string,
        root: string
      ) => string | null;
    }>('.github/scripts/pr-visual-redirect-stub-capture.mjs');

    const root = mkdtempSync(resolve(tmpdir(), 'jovie-redirect-stub-'));
    const routesDir = resolve(root, 'apps/web/constants');
    mkdirSync(routesDir, { recursive: true });
    writeFileSync(
      resolve(routesDir, 'routes.ts'),
      "export const APP_ROUTES = { DEMO: '/app/synthetic-capture' } as const;\n"
    );

    const pageRel = 'apps/web/app/synthetic-stub/page.tsx';
    const pageDir = resolve(root, 'apps/web/app/synthetic-stub');
    mkdirSync(pageDir, { recursive: true });
    writeFileSync(
      resolve(pageDir, 'page.tsx'),
      `import { redirect } from 'next/navigation';
export default function SyntheticStubPage() {
  redirect('/app/synthetic-capture?probe=1');
}
`
    );

    expect(resolveRedirectStubCaptureTarget(pageRel, root)).toBe(
      '/app/synthetic-capture?probe=1'
    );
  });

  it('throws when a redirect stub has no static destination', async () => {
    const { resolveRedirectStubCaptureTarget } = await loadModule<{
      resolveRedirectStubCaptureTarget: (
        pageFile: string,
        root: string
      ) => string | null;
    }>('.github/scripts/pr-visual-redirect-stub-capture.mjs');

    const root = mkdtempSync(resolve(tmpdir(), 'jovie-redirect-stub-'));
    mkdirSync(resolve(root, 'apps/web/constants'), { recursive: true });
    writeFileSync(
      resolve(root, 'apps/web/constants/routes.ts'),
      "export const APP_ROUTES = { DEMO: '/app/demo' } as const;\n"
    );

    const pageRel = 'apps/web/app/dynamic-stub/page.tsx';
    const pageDir = resolve(root, 'apps/web/app/dynamic-stub');
    mkdirSync(pageDir, { recursive: true });
    writeFileSync(
      resolve(pageDir, 'page.tsx'),
      `import { redirect } from 'next/navigation';
export default async function DynamicStubPage({ searchParams }) {
  redirect(searchParams.next ? '/app/a' : '/app/b');
}
`
    );

    expect(() => resolveRedirectStubCaptureTarget(pageRel, root)).toThrow(
      /static capture target/
    );
  });

  it('resolves every redirect-only app page in the reachability index', async () => {
    const { isRedirectOnlyPageSource, resolveRedirectStubCaptureTarget } =
      await loadModule<{
        isRedirectOnlyPageSource: (source: string) => boolean;
        resolveRedirectStubCaptureTarget: (
          pageFile: string,
          root: string
        ) => string | null;
      }>('.github/scripts/pr-visual-redirect-stub-capture.mjs');

    const appDir = resolve(repoRoot, 'apps/web/app');
    const walk = (dir: string, out: string[] = []): string[] => {
      for (const ent of readdirSync(dir)) {
        const absolute = resolve(dir, ent);
        if (statSync(absolute).isDirectory()) walk(absolute, out);
        else if (ent === 'page.tsx')
          out.push(relative(repoRoot, absolute).replace(/\\/g, '/'));
      }
      return out;
    };

    const unresolved: string[] = [];
    for (const pageFile of walk(appDir)) {
      const normalized = pageFile.replace(/\\/g, '/');
      const source = readFileSync(resolve(repoRoot, normalized), 'utf8');
      if (!isRedirectOnlyPageSource(source)) continue;
      try {
        resolveRedirectStubCaptureTarget(normalized, repoRoot);
      } catch {
        unresolved.push(normalized);
      }
    }

    expect(unresolved).toEqual([]);
  }, 30_000);
});
