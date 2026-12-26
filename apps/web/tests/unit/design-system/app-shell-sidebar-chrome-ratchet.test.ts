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
    ).toMatch(
      /getSidebarNavRowClassName\(\{ calm: true, active: highlighted \}\)/
    );
    expect(read('components/organisms/UnifiedSidebar.css')).toMatch(
      /\.sidebar-pen-chat:not\(\[data-nav-highlighted="true"\]\)/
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

  it('keeps update and install cards quiet: one line, no fill, no image', () => {
    const cards = read('components/shell/SidebarDockCards.tsx');
    const quiet =
      cards.slice(0, cards.indexOf('export interface DockWhatsNewCardProps')) +
      cards.slice(cards.indexOf('export interface DockInstallCardProps'));
    expect(quiet).not.toMatch(/\.css'|InsetPanel|tone=|bg-|url\(/);
    expect(quiet).toMatch(/truncate/);
    expect(quiet).toContain('h-8');
    expect(cards).toContain('line-clamp-2');
    expect(read('components/organisms/SettingsSidebarNav.tsx')).toMatch(
      /'mt-2'/
    );
  });
});
