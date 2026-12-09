import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../../../..');

const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

/**
 * search-centered-top (JOV-16959): one shared top-bar search, dead center in
 * DashboardHeader on every Jovie and Ovie shell route — never left-aligned.
 */
describe('search-centered-top shell invariant', () => {
  it('centers inline search in DashboardHeader via data-search-centered-top', () => {
    const header = read(
      'apps/web/components/features/dashboard/organisms/DashboardHeader.tsx'
    );
    expect(header).toMatch(/data-search-centered-top='true'/);
    expect(header).toMatch(/data-testid='dashboard-header-search-slot'/);
    expect(header).toMatch(/left-1\/2/);
    expect(header).toMatch(/-translate-x-1\/2/);
    expect(header).not.toMatch(
      /showInlineSearch[\s\S]*ml-auto flex min-w-0 shrink-0 items-center justify-start/
    );
  });

  it('mounts HeaderSearchField in AuthShell for customer and Ovie, not admin or setup mode', () => {
    const shell = read('apps/web/components/organisms/AuthShell.tsx');
    expect(shell).toMatch(/hideHeaderSearch/);
    expect(shell).toMatch(/HeaderSearchFieldLazy/);
    const searchSurfaceBlock = shell.match(/searchSurface=\{[\s\S]*?\}/)?.[0];
    expect(searchSurfaceBlock).toBeDefined();
    expect(searchSurfaceBlock).toMatch(
      /section === 'admin' \|\| hideHeaderSearch/
    );
    expect(searchSurfaceBlock).not.toMatch(/section === 'ov'/);
  });
});
