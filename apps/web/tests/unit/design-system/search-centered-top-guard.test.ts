import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../../../..');

const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

/**
 * One shell search (JOV-16959). On desktop it is the sidebar's first row
 * (SidebarSearchRow) and the header shows no second one; where that row is
 * absent (phones, Settings) the header search stays dead center, never left.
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

  it('mounts HeaderSearchField in AuthShell for customer and Ovie, not admin', () => {
    const shell = read('apps/web/components/organisms/AuthShell.tsx');
    expect(shell).toMatch(
      /searchSurface=\{\s*section === 'admin' \? null : <HeaderSearchFieldLazy \/>/
    );
    const searchSurfaceBlock = shell.match(/searchSurface=\{[\s\S]*?\}/)?.[0];
    expect(searchSurfaceBlock).toBeDefined();
    expect(searchSurfaceBlock).not.toMatch(/section === 'ov'/);
  });

  it('puts the one desktop search in the sidebar first row and hides the header copy', () => {
    const sidebar = read('apps/web/components/organisms/UnifiedSidebar.tsx');
    expect(sidebar).toMatch(
      /penRail && !isRouteSidebar && !contextualIndex \? \(\s*<SidebarSearchRow \/>/
    );
    const index = read('apps/web/components/shell/SidebarContextualIndex.tsx');
    expect(index).toMatch(/<SidebarSearchRow search=\{search\} \/>/);
    const css = read('apps/web/components/organisms/UnifiedSidebar.css');
    expect(css).toMatch(
      /body:has\(\[data-sidebar-search-row\]\)\s+\[data-testid="header-search-field"\]\s*\{\s*display: none;/
    );
  });
});
