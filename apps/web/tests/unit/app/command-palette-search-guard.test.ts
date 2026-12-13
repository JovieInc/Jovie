import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '../../..');

function readSource(path: string): string {
  return readFileSync(join(ROOT, path), 'utf-8');
}

describe('command palette search shell guard', () => {
  it('keeps the active route mounted while Cmd+K renders the dialog overlay', () => {
    const wrapper = readSource('components/organisms/AuthShellWrapper.tsx');
    const palette = readSource('components/organisms/CommandPalette.tsx');

    expect(wrapper).not.toMatch(
      /import\s+\{\s*HeaderSearchSurface\s*\}\s+from/
    );
    expect(wrapper).not.toContain('<HeaderSearchSurface');
    expect(wrapper).not.toContain('stopImmediatePropagation');
    expect(wrapper).not.toContain('headerSearchSurface=');
    expect(wrapper).not.toContain('isHeaderSearchActive=');
    expect(wrapper).not.toContain('CommandPaletteMainSurface');
    expect(wrapper).not.toContain('Activity');
    expect(wrapper).not.toContain('isCommandPaletteOpen');
    expect(palette).toContain("presentation='dialog'");
    expect(palette).toContain('isCommandPaletteOpen');
  });

  it('puts Search in the top bar field, with no Search row in the sidebar rail', () => {
    const authShell = readSource('components/organisms/AuthShell.tsx');
    const sidebar = readSource('components/organisms/UnifiedSidebar.tsx');
    const navigation = readSource(
      'components/features/dashboard/dashboard-nav/DashboardNav.tsx'
    );

    expect(authShell).not.toContain('HeaderSearchSurfaceFromContext');
    expect(authShell).not.toContain('useOptionalHeaderActions');
    // Tim 2026-12-05 (Work IA adopted): the one search field lives in the top
    // bar, replacing the sidebar Search row.
    expect(authShell).toContain('searchSurface=');
    expect(authShell).toContain('HeaderSearchField');
    expect(authShell).not.toContain('isSearchActive=');
    expect(sidebar).toContain('HeaderSearchSurfaceFromContext');
    expect(sidebar).toMatch(
      /<DashboardNav(?:\s[^>]*)?>[\s\S]*?<HeaderSearchSurfaceFromContext[\s\S]*?<\/DashboardNav>/
    );
    expect(navigation).toContain("data-sidebar-search-slot='true'");
    expect(authShell).toContain('commandPaletteHeader');
  });

  it('keeps Search out of duplicate navigation rows', () => {
    const source = readSource(
      'components/features/dashboard/dashboard-nav/DashboardNav.tsx'
    );

    expect(source).not.toContain('openHeaderSearch');
    expect(source).not.toContain("name: 'Search'");
    expect(source).not.toContain("name='Search'");
    expect(source).not.toContain('openCommandPalette');
    expect(source).not.toContain('globalThis.dispatchEvent');
    expect(source).not.toMatch(
      /new\s+Event\(\s*OPEN_COMMAND_PALETTE_EVENT\s*\)/
    );
  });

  it('keeps the sidebar trigger local while cmdk owns debounced remote search', () => {
    const connectorSource = readSource(
      'components/shell/HeaderSearchSurfaceFromContext.tsx'
    );
    const clientSource = readSource('components/shell/header-search-client.ts');

    expect(connectorSource).not.toContain('useReleasesQuery');
    expect(connectorSource).not.toContain('loadReleaseMatrix');
    expect(connectorSource).toContain('openCommandPalette');
    expect(clientSource).toContain('/api/search/header');
    expect(clientSource).toContain('signal');
    expect(readSource('components/organisms/CommandPalette.tsx')).toContain(
      "presentation='dialog'"
    );
  });
});
