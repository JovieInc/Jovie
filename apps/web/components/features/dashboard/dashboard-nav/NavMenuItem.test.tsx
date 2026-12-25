import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { Music, SquarePen } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { getSidebarNavRowClassName } from '@/components/shell/SidebarNavItem';
import { NAV_SHORTCUTS } from '@/lib/keyboard-shortcuts';
import { chatNavItem } from './config';
import { NavMenuInteractiveElement, NavMenuItem } from './NavMenuItem';

vi.mock('@/lib/desktop/electron-bridge', () => ({
  useIsElectronRuntime: () => false,
}));

function readWebSource(sourcePath: string): string {
  const webRoot = process.cwd().endsWith('/apps/web')
    ? process.cwd()
    : resolve(process.cwd(), 'apps/web');
  return readFileSync(resolve(webRoot, sourcePath), 'utf8');
}

describe('NavMenuItem', () => {
  it('renders a current phone link without desktop shortcut or pending state', () => {
    render(
      <NavMenuInteractiveElement
        item={{
          id: 'library',
          name: 'Work',
          href: '/app/library',
          icon: Music,
        }}
        isActive
        className='min-h-11'
        onLinkClick={vi.fn()}
      >
        Work
      </NavMenuInteractiveElement>
    );
    const link = screen.getByRole('link', { name: 'Work' });
    expect(link).toHaveAttribute('href', '/app/library');
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(link).not.toHaveAttribute('aria-keyshortcuts');
    expect(link).not.toHaveAttribute('aria-busy');
  });

  it('keeps shortcut metadata on the link and puts the visual label in its badge slot', () => {
    render(
      <NavMenuItem
        item={{
          id: 'library',
          name: 'Library',
          href: '/app/library',
          icon: Music,
          badge: <time>27d</time>,
        }}
        shortcut={NAV_SHORTCUTS.library}
        isActive={false}
      />
    );

    const link = screen.getByRole('link', { name: /^Library\s*27d$/ });
    const keys = link.getAttribute('aria-keyshortcuts');
    expect(keys).toMatch(/^G [A-Z]$/);
    const label = link.querySelector('[data-shortcut-label]');
    expect(label).toHaveAttribute('data-shortcut-label', keys);
    expect(label).toHaveAttribute('aria-hidden', 'true');
    expect(label?.parentElement).toContainElement(screen.getByText('27d'));
  });

  it('keeps a long primary label in its assigned grid track with a right-edge fade', () => {
    const name =
      'A deliberately long primary destination that must fade instead of overflowing';

    render(
      <NavMenuItem
        item={{
          id: 'library',
          name,
          href: '/app/library',
          icon: Music,
        }}
        isActive={false}
      />
    );

    const label = screen.getByText(name);
    expect(label.className).toContain('w-full');
    expect(label.className).toContain('justify-self-stretch');
    expect(label.className).toContain('overflow-hidden');
    expect(label.className).toContain('mask-image:linear-gradient');
    expect(label.className).not.toContain('justify-self-start');
  });

  // JOV-6181 (desktop rail companion): the compact New Chat create row is
  // w-fit with an auto-sized label track, so its span hugs the text — the
  // full-track terminal fade would shear the trailing glyph ("Chat" -> "Cha")
  // with rail space free. Primary/secondary create tones keep the raw clip.
  it('keeps the New Chat primary rail label off the terminal fade', () => {
    render(
      <NavMenuItem
        item={{
          id: 'chat',
          name: 'New Chat',
          href: '/app/chat',
          icon: SquarePen,
          tone: 'primary',
        }}
        isActive={false}
      />
    );

    const label = screen.getByText('New Chat');
    expect(label.className).toContain('w-full');
    expect(label.className).toContain('justify-self-stretch');
    expect(label.className).toContain('overflow-hidden');
    expect(label.className).not.toContain('mask-image');
  });

  // JOV-6181: same assertion, but through the real shipped config object so a
  // config regression (tone dropped, renamed label) cannot silently re-expose
  // the fade on the row the production rail hands to NavMenuItem.
  it('keeps the configured chatNavItem label unmasked', () => {
    expect(chatNavItem.name).toBe('New Chat');
    expect(chatNavItem.tone).toBe('primary');

    render(<NavMenuItem item={chatNavItem} isActive={false} />);

    const label = screen.getByText('New Chat');
    expect(label.className).not.toContain('mask-image');
  });

  it('forwards calm rail geometry to the shared shell chrome', () => {
    render(
      <NavMenuItem
        calm
        item={{
          id: 'library',
          name: 'Library',
          href: '/app/library',
          icon: Music,
        }}
        isActive
      />
    );

    const row = screen.getByRole('link', { name: 'Library' });
    // Founder lock 2026-09-25 (Linear-scale density): calm rows are 28px.
    const rowHeight = 'h-(--app-shell-sidebar-row-height)';
    expect(row.className).toContain(rowHeight);
    // Consumers must retain the owner primitive's collapsed row height too;
    // otherwise every item below this row moves during a rail toggle.
    const collapsedHeight = getSidebarNavRowClassName({
      calm: true,
      collapsed: true,
    })
      .split(' ')
      .find(value => value.startsWith('h-'));
    expect(collapsedHeight).toBe(rowHeight);
    expect(row).toHaveClass(collapsedHeight!);
    for (const override of row.className
      .split(' ')
      .filter(value =>
        value.startsWith('group-data-sidebar-contextual-rail:h-')
      )) {
      expect(override.split(':').at(-1)).toBe(collapsedHeight);
    }
    expect(row.className).toContain('rounded-lg');
    expect(row.className).toContain('grid-cols-(--app-shell-sidebar-nav-grid)');
    expect(row.querySelector('[data-seam]')).not.toBeNull();
  });

  it('lets the nav owner withhold the selected paint from the current page while another row is pending', () => {
    render(
      <NavMenuItem
        item={{ id: 'home', name: 'Home', href: '/app', icon: Music }}
        isActive
        highlighted={false}
      />
    );
    const row = screen.getByRole('link', { name: 'Home' });
    // Still the page for assistive tech...
    expect(row).toHaveAttribute('aria-current', 'page');
    // ...but it does not paint selected next to the pending destination.
    expect(row).not.toHaveAttribute('data-nav-highlighted');
    expect(row.className).not.toContain('bg-sidebar-accent-active');
  });

  it('marks the selected paint with data-nav-highlighted by default', () => {
    render(
      <NavMenuItem
        item={{
          id: 'library',
          name: 'Work',
          href: '/app/library',
          icon: Music,
        }}
        isActive
      />
    );
    expect(screen.getByRole('link', { name: 'Work' })).toHaveAttribute(
      'data-nav-highlighted',
      'true'
    );
  });

  it('acknowledges a pending destination without changing row geometry', () => {
    render(
      <NavMenuItem
        calm
        item={{
          id: 'library',
          name: 'Library',
          href: '/app/library',
          icon: Music,
        }}
        isActive={false}
        pending
      />
    );

    const row = screen.getByRole('link', { name: 'Library' });
    expect(row).toHaveAttribute('aria-busy', 'true');
    expect(row).toHaveAttribute('data-navigation-item-id', 'library');
    expect(row).toHaveAttribute('data-navigation-pending', 'true');
    expect(row.className).toContain('bg-sidebar-accent-active');
    expect(row.className).toContain('h-(--app-shell-sidebar-row-height)');
    expect(row.className).toContain('grid-cols-(--app-shell-sidebar-nav-grid)');
  });

  it('stages the label exit out of the collapsed grid flow (JOV-4522)', () => {
    render(
      <NavMenuItem
        item={{
          id: 'library',
          name: 'Library',
          href: '/app/library',
          icon: Music,
        }}
        isActive={false}
      />
    );

    const label = screen.getByText('Library');
    // Absolute positioning in the collapsed rail lifts the label out of the
    // single-column grid so it fades/drifts instead of wrapping a phantom row
    // or snapping to display:none.
    expect(label.className).toContain(
      'group-data-sidebar-contextual-rail:absolute'
    );
    expect(label.className).toContain(
      'group-data-sidebar-contextual-rail:opacity-0'
    );
    expect(label.className).toContain('duration-cinematic');
    expect(label.className).not.toContain(
      'group-data-sidebar-contextual-rail:hidden'
    );
  });

  it('imports sidebar chrome from the modular sidebar specifier', () => {
    const source = readWebSource(
      'components/features/dashboard/dashboard-nav/NavMenuItem.tsx'
    );
    expect(source).toContain("@/components/organisms/sidebar'");
    expect(source).not.toContain(`@/components/organisms/${'Sidebar'}'`);
  });

  it('renders the button row on the headless PlainButton atom', () => {
    render(
      <NavMenuItem
        item={{
          id: 'library',
          name: 'Library',
          href: '/app/library',
          icon: Music,
        }}
        isActive={false}
        renderAsButton
      />
    );
    const button = screen.getByRole('button', { name: 'Library' });
    expect(button).toHaveAttribute('data-slot', 'plain-button');
    expect(button).toHaveAttribute('type', 'button');
  });
});
