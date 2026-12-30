import { resolve } from 'node:path';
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
  });

  it('remaps /app/insights redirect stub URLs to Contacts Insights', async () => {
    const { captureUrlForPage } = await loadModule<{
      captureUrlForPage: (file: string, url: string, root: string) => string;
    }>('.github/scripts/pr-visual-redirect-stub-capture.mjs');

    const page = 'apps/web/app/app/(shell)/insights/page.tsx';
    expect(captureUrlForPage(page, '/app/insights', join(''))).toBe(
      '/app/contacts?tab=insights'
    );
  });
});
