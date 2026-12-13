import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = path.resolve(__dirname, '../../..');

function read(relativePath: string): string {
  return readFileSync(path.join(webRoot, relativePath), 'utf8');
}

describe('app shell sidebar chrome ratchet (mac dogfood pass 2)', () => {
  it('constrains horizontal overflow on shell aside owners', () => {
    const sources = [
      'components/organisms/AppShellFrame.tsx',
      'components/organisms/sidebar/sidebar.tsx',
      'components/shell/AppShellRightRail.tsx',
      'components/molecules/drawer/RightDrawer.tsx',
    ];
    for (const file of sources) {
      const source = read(file);
      expect(source, file).toMatch(/min-w-0/);
      expect(source, file).toMatch(/overflow-x-clip/);
    }
    const drawer = read('components/molecules/drawer/RightDrawer.tsx');
    expect(drawer).toMatch(/width: isOpen \? width : 0/);
    expect(drawer).toMatch(/width: Math\.max\(0, width - 2\)/);
  });

  it('keeps Chat active styling on the shared nav pill, not the outline ring', () => {
    expect(
      read('components/features/dashboard/dashboard-nav/SidebarChatAction.tsx')
    ).toMatch(/getSidebarNavRowClassName\(\{ calm: true, active: current \}\)/);
    expect(read('components/organisms/UnifiedSidebar.css')).toMatch(
      /\.sidebar-pen-chat:not\(\[aria-current="page"\]\)/
    );
  });

  it('collapses the Pen sidebar header on Electron and mounts the bell on the titlebar row', () => {
    expect(read('components/organisms/UnifiedSidebar.tsx')).toContain(
      'hidePenSidebarHeader'
    );
    expect(read('components/organisms/DesktopTitlebar.tsx')).toContain(
      'electron-titlebar-inbox-bell'
    );
    expect(read('components/shell/SidebarHeaderActions.tsx')).toContain(
      'bellInTitlebar'
    );
  });

  it("wraps What's new deck copy on two lines without mid-word nowrap ellipsis", () => {
    const css = read('components/shell/SidebarDockCards.css');
    expect(css).toContain('--editorial-deck-max-lines: 2;');
    expect(css).toContain(
      '-webkit-line-clamp: var(--editorial-deck-max-lines);'
    );
    expect(css).toContain(
      'calc(var(--editorial-deck-line-height) * var(--editorial-deck-max-lines))'
    );
    expect(css).toContain('line-height: var(--editorial-deck-line-height);');
    expect(css).not.toMatch(
      /\.sidebar-editorial-deck[\s\S]*white-space:\s*nowrap/
    );
    expect(read('components/organisms/SettingsSidebarNav.tsx')).toMatch(
      /'mt-2'/
    );
  });
});
