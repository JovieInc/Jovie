import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BREAKPOINTS } from '@/hooks/useBreakpoint';

const webRoot = path.resolve(__dirname, '../../..');

describe('shell UX regressions source contracts (JOV-3958/3959/3960)', () => {
  it('keeps the left flyout peek wired with hover intent and an uncoverable in-content toggle', () => {
    // #22207 removed the left hover peek because the pointer landed on a
    // control the flyout then covered. The flyout returns only with both
    // guards: a hover-intent dwell, and the in-content toggle opting out of
    // peek triggers. Dropping either reintroduces the bug.
    const read = (file: string) =>
      readFileSync(path.join(webRoot, file), 'utf8');
    const provider = read('components/organisms/sidebar/context.tsx');
    expect(provider).toMatch(/useRailPreview\(\{[\s\S]*?side: 'left'/);
    expect(provider).toContain('enterIntentMs: SHELL_RAIL_PREVIEW_INTENT_MS');
    expect(read('components/organisms/AuthShell.tsx')).toContain(
      '<SidebarCollapseButton previewTrigger={false} />'
    );
    expect(read('components/organisms/sidebar/sidebar.tsx')).toContain(
      'shadow-(--app-shell-drawer-shadow)'
    );
  });

  it('anchors sidebar footer on a full-height flex chain (JOV-3960)', () => {
    const sidebar = readFileSync(
      path.join(webRoot, 'components/organisms/sidebar/sidebar.tsx'),
      'utf8'
    );
    const frame = readFileSync(
      path.join(webRoot, 'components/organisms/AppShellFrame.tsx'),
      'utf8'
    );
    const unified = readFileSync(
      path.join(webRoot, 'components/organisms/UnifiedSidebar.tsx'),
      'utf8'
    );

    expect(sidebar).toMatch(
      /group peer relative max-lg:hidden h-full min-h-0 shrink-0/
    );
    expect(frame).toMatch(
      /data-testid='app-shell-sidebar-mount'[\s\S]*?h-full min-h-0/
    );
    expect(unified).toMatch(/<SidebarFooter\s+className=\{cn\(\s*'mt-auto\b/);
  });

  it('contains the live profile preview in a full-height rail host (JOV-3958)', () => {
    const host = readFileSync(
      path.join(webRoot, 'app/app/(shell)/chat/ChatEntityRightPanelHost.tsx'),
      'utf8'
    );
    const css = readFileSync(
      path.join(webRoot, 'styles/system-b-app.css'),
      'utf8'
    );
    const rail = readFileSync(
      path.join(webRoot, 'components/shell/AppShellRightRail.tsx'),
      'utf8'
    );

    expect(host).toContain("data-testid='chat-profile-preview-rail'");
    expect(host).toContain('system-b-chat-profile-preview-card');
    const previewHost = css.match(
      /:where\(\.system-b-chat-profile-preview-card\)\s*\{[^}]*\}/
    )?.[0];
    expect(previewHost).toBeDefined();
    expect(previewHost).toContain('height: 100%');
    expect(previewHost).not.toContain('box-shadow');
    expect(previewHost).not.toContain('border:');
    // Founder call (2026-11-08): the open rail pushes content and never lays
    // on top of it. The slot is an in-flow column at lg+, never absolute.
    expect(rail).toContain('shell-inspector-rail');
    expect(rail).not.toContain('shell-inspector-overlay');
    const foundation = readFileSync(
      path.join(webRoot, 'styles/tailwind-foundation.css'),
      'utf8'
    );
    expect(foundation).not.toContain('@utility shell-inspector-overlay');
    const slot = foundation.slice(
      foundation.indexOf('@utility shell-inspector-rail')
    );
    expect(slot).toMatch(/height: 0;[\s\S]*width: 0;[\s\S]*overflow: visible;/);
    const desktop = slot.slice(
      slot.indexOf(`@media (min-width: ${BREAKPOINTS.lg}px)`)
    );
    expect(desktop.indexOf('@media')).toBe(0);
    const desktopBase = desktop.slice(0, desktop.indexOf('&:has('));
    expect(desktopBase).not.toContain('position: absolute');
    expect(desktopBase).not.toContain('inset-inline-end');
    expect(desktopBase).toContain('flex: none;');
    expect(desktopBase).toContain('width: auto;');
    // A rail with no phased drawer (still loading) reserves no gap.
    expect(desktopBase).toContain('padding-inline-start: 0;');
    expect(desktopBase).not.toContain('var(--app-shell-gap)');
    expect(slot).toContain(
      '&:has([data-rail-phase="open"], [data-rail-phase="opening"])'
    );
    // Only a transient preview drawer may float over the route.
    expect(slot).toContain(
      '&:has([data-rail-presentation="overlay"]:not([data-rail-phase="closed"]))'
    );
    expect(rail).not.toMatch(/lg:flex-col lg:self-start lg:overflow-hidden/);

    // JOV-8944: AppShellFrame must mount the rail as the main plane's next
    // column (sibling of the route column), never inside the route surface.
    const frameSource = readFileSync(
      path.join(webRoot, 'components/organisms/AppShellFrame.tsx'),
      'utf8'
    );
    const frameOpen =
      frameSource.indexOf('{rightPanel ? (') >= 0
        ? frameSource.slice(frameSource.indexOf('{rightPanel ? ('))
        : '';
    expect(frameOpen).toContain('<AppShellRightRail');
    expect(frameSource).not.toMatch(
      /data-app-shell-main-content[\s\S]{0,800}<AppShellRightRail/
    );
  });

  it('keeps the sidebar collapse toggle borderless (JOV-3959)', () => {
    const source = readFileSync(
      path.join(
        webRoot,
        'components/molecules/sidebar-collapse-button/SidebarCollapseButton.tsx'
      ),
      'utf8'
    );

    expect(source).toContain('<RailToggleButton');
    expect(source).toContain("side='left'");
    expect(source).not.toContain('hover:border-default');
    expect(source).not.toContain('rounded-md border');
  });

  it('routes both shell sides through the shared rail-toggle primitive (JOV-4606)', () => {
    const leftToggle = readFileSync(
      path.join(
        webRoot,
        'components/molecules/sidebar-collapse-button/SidebarCollapseButton.tsx'
      ),
      'utf8'
    );
    const rightToggle = readFileSync(
      path.join(webRoot, 'components/shell/ArtistProfileRailToggle.tsx'),
      'utf8'
    );
    const sharedToggle = readFileSync(
      path.join(webRoot, 'components/atoms/RailToggleButton.tsx'),
      'utf8'
    );

    expect(leftToggle).toContain('<RailToggleButton');
    expect(leftToggle).toContain("side='left'");
    expect(rightToggle).toContain('<RailToggleButton');
    expect(rightToggle).toContain("side='right'");
    // JOV-7207 (2026-10-03): the arrow-bearing Lucide panel glyphs are banned;
    // the toggle resolves its art from the Jovie-owned rail icon family.
    for (const banned of [
      'PanelLeftClose',
      'PanelLeftOpen',
      'PanelRightClose',
      'PanelRightOpen',
      'Chevron',
    ])
      expect(sharedToggle).not.toContain(banned);
    expect(sharedToggle).toContain('railIconName(side, open)');
    expect(sharedToggle).toContain(
      "import { IconButton, TooltipShortcut } from '@jovie/ui'"
    );
    expect(sharedToggle).toContain('<IconButton');
    expect(sharedToggle).toContain("variant='ghost'");
    expect(sharedToggle).toContain("size='sm'");
    expect(sharedToggle).not.toContain('<Button');
    expect(sharedToggle).not.toContain('h-7 w-7 rounded-full');
    expect(sharedToggle).not.toContain("size='icon'");
    expect(sharedToggle).not.toContain('active:scale');
    expect(sharedToggle).toContain("from '@/components/atoms/Icon'");
  });

  it('routes authenticated sidebar, search, and rail glyphs through the shared Icon registry (JOV-4701)', () => {
    const navItem = readFileSync(
      path.join(
        webRoot,
        'components/features/dashboard/dashboard-nav/NavMenuItem.tsx'
      ),
      'utf8'
    );
    const search = readFileSync(
      path.join(webRoot, 'components/shell/HeaderSearchSurfaceFromContext.tsx'),
      'utf8'
    );

    expect(navItem).toContain("from '@/components/atoms/Icon'");
    expect(navItem).toContain('item.iconName ?');
    expect(search).toContain("from '@/components/atoms/Icon'");
    expect(search).toContain("name='Search'");
  });

  it('routes sidebar thread utilities through the shared Icon registry and sidebar sizing contract (JOV-4716)', () => {
    const threads = readFileSync(
      path.join(webRoot, 'components/shell/SidebarThreadsSection.tsx'),
      'utf8'
    );
    const icons = readFileSync(
      path.join(webRoot, 'components/atoms/Icon.tsx'),
      'utf8'
    );

    expect(threads).toContain("from '@/components/atoms/Icon'");
    expect(threads).toContain('getSidebarNavIconClassName');
    expect(threads).not.toContain("from 'lucide-react'");
    expect(threads).toContain("name='Ellipsis'");
    expect(threads).toContain("name='RefreshCw'");
    expect(threads).toContain("name='Plus'");
    expect(threads).toContain("name='ArrowRight'");
    expect(threads).toContain('newThreadAction');
    expect(threads).not.toContain("name='MessageSquarePlus'");
    expect(icons).toContain('ArrowRight,');
    expect(icons).toContain('Plus,');
  });

  it('keeps left allocation, main-plane geometry, and right allocation on one rail-motion contract (JOV-4522)', () => {
    const frame = readFileSync(
      path.join(webRoot, 'components/organisms/AppShellFrame.tsx'),
      'utf8'
    );
    const unified = readFileSync(
      path.join(webRoot, 'components/organisms/UnifiedSidebar.tsx'),
      'utf8'
    );
    const rail = readFileSync(
      path.join(webRoot, 'components/shell/AppShellRightRail.tsx'),
      'utf8'
    );
    const drawer = readFileSync(
      path.join(webRoot, 'components/molecules/drawer/RightDrawer.tsx'),
      'utf8'
    );
    const dock = readFileSync(
      path.join(webRoot, 'components/shell/ShellAudioDock.tsx'),
      'utf8'
    );

    // Allocation and main-plane movement share the shell-motion primitives —
    // no route-local width/transform physics re-declared at the slots.
    expect(frame).toContain("data-shell-rail-motion='coordinated'");
    expect(frame).toContain('SHELL_RAIL_FRAME_GAP');
    expect(frame).toContain('SHELL_RAIL_ALLOCATION');
    expect(frame).toContain('SHELL_RAIL_MAIN_PLANE');
    expect(unified).toContain("data-shell-rail-motion='left'");
    expect(unified).toContain('SHELL_RAIL_ALLOCATION');
    expect(rail).toContain("data-shell-rail-motion='right'");
    expect(rail).toContain('SHELL_RAIL_ALLOCATION');
    expect(drawer).toContain('SHELL_RAIL_ALLOCATION');
    expect(drawer).toContain('SHELL_RAIL_SHEET');
    expect(dock).toContain("data-shell-rail-motion='dock'");

    const sidebarPrimitive = readFileSync(
      path.join(webRoot, 'components/organisms/sidebar/sidebar.tsx'),
      'utf8'
    );

    // Shared closed/opening/open/closing lifecycle is surfaced for
    // certification on both rails, and the closing phase keeps the drawer
    // visible so opacity + travel stage against the width give-back.
    expect(sidebarPrimitive).toContain('useRailMotionPhase');
    expect(sidebarPrimitive).toContain('data-rail-phase');
    expect(drawer).toContain('useRailMotionPhase');
    expect(drawer).toContain('data-rail-phase');
    expect(drawer).toContain(
      "railPhase === 'closed' ? 'invisible' : 'visible'"
    );

    // The collapse toggle stays reachable in the 52px icon rail: it is
    // ordered first while the brand cluster and header actions stage out.
    // The brand row's trailing controls live in SidebarHeaderActions; the
    // collapsed-rail order comes from the shared rail-motion contract.
    const headerActions = readFileSync(
      path.join(webRoot, 'components/shell/SidebarHeaderActions.tsx'),
      'utf8'
    );
    expect(unified).toContain('<SidebarHeaderActions');
    expect(headerActions).toContain('SHELL_RAIL_TOGGLE_LEAD');
    expect(
      readFileSync(
        path.join(webRoot, 'components/shell/rail-motion.ts'),
        'utf8'
      )
    ).toMatch(
      /SHELL_RAIL_TOGGLE_LEAD =\s*'group-data-\[collapsible=icon\]:order-first/
    );
    expect(headerActions).toContain("data-sidebar-header-actions='true'");

    // Long labels stage out (max-width + opacity + travel) instead of
    // popping to display:none at frame one.
    expect(unified).toContain('SHELL_RAIL_LABEL');
    expect(unified).not.toContain("group-data-[collapsible=icon]:hidden'");
  });
});
