import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import {
  type ComponentPropsWithoutRef,
  forwardRef,
  type ReactNode,
} from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';
import { DashboardDataProvider } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { SidebarProvider } from '@/components/organisms/sidebar';
import { UnifiedSidebar } from '@/components/organisms/UnifiedSidebar';
import { APP_ROUTES } from '@/constants/routes';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { ShellSidebarOverrideProvider } from '@/contexts/ShellSidebarOverrideContext';
import { AppFlagProvider } from '@/lib/flags/client';
import { APP_FLAG_DEFAULTS } from '@/lib/flags/contracts';

/**
 * Sidebar header row guard (Tim, 2026-11-14 screenshot of jov.ie/app):
 * the bell's focus ring was clipped by the staged header cluster's
 * `overflow-hidden`, and the bell, search and rail toggle used three
 * different box, radius, icon and hit-area treatments.
 *
 * jsdom has no Tailwind stylesheet, so these assertions read the class
 * contract. The browser half (real ring rects vs. clipping ancestors) lives
 * in tests/e2e/utils/focus-ring-clipping.ts.
 */

vi.mock('next/link', () => ({
  default: forwardRef<
    HTMLAnchorElement,
    ComponentPropsWithoutRef<'a'> & { readonly prefetch?: boolean }
  >(function TestLink({ prefetch, ...props }, ref) {
    return <a {...props} data-prefetch={String(prefetch)} ref={ref} />;
  }),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => APP_ROUTES.DASHBOARD,
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

vi.mock('@/lib/desktop/electron-bridge', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/desktop/electron-bridge')>()),
  isElectronRuntime: () => false,
  useIsElectronRuntime: () => false,
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ signOut: vi.fn() }),
}));

vi.mock('@/features/dashboard/dashboard-nav', () => ({
  DashboardNav: ({ children }: { readonly children?: ReactNode }) => (
    <div data-testid='dashboard-nav'>{children}</div>
  ),
}));

vi.mock('@/components/organisms/user-button', () => ({
  UserButton: () => <div data-testid='user-button' />,
}));

// The bridge owns only the footer (dock and O); the header is under test.
vi.mock('@/components/organisms/SidebarDockBridge', () => ({
  SidebarDockBridge: () => null,
}));

const dashboardData = {
  user: { id: 'user_123' },
  creatorProfiles: [],
  selectedProfile: null,
  needsOnboarding: false,
  sidebarCollapsed: false,
  hasSocialLinks: false,
  hasMusicLinks: false,
  isAdmin: false,
  tippingStats: {
    tipClicks: 0,
    qrTipClicks: 0,
    linkTipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
  profileCompletion: {
    percentage: 0,
    completedCount: 0,
    totalCount: 6,
    steps: [],
    profileIsLive: false,
  },
} as unknown as DashboardData;

function renderHeader({
  open = true,
  data,
}: {
  readonly open?: boolean;
  readonly data?: Partial<DashboardData>;
} = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AppFlagProvider initialFlags={APP_FLAG_DEFAULTS}>
        <DashboardDataProvider value={{ ...dashboardData, ...data }}>
          <HeaderActionsProvider>
            <TooltipProvider>
              <SidebarProvider defaultOpen={open}>
                <ShellSidebarOverrideProvider>
                  <UnifiedSidebar
                    section='dashboard'
                    headerOwnsCollapsedToggle
                  />
                </ShellSidebarOverrideProvider>
              </SidebarProvider>
            </TooltipProvider>
          </HeaderActionsProvider>
        </DashboardDataProvider>
      </AppFlagProvider>
    </QueryClientProvider>
  );
}

function tokens(element: Element): string[] {
  return (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
}

/** Variant prefixes that are always on at desktop widths (or unconditional). */
const ALWAYS_ON_PREFIX = /^(?:(?:sm|md|lg|xl|2xl):)*$/;

function activeTokens(element: Element): string[] {
  return tokens(element).filter(token => {
    const cut = token.lastIndexOf(':');
    if (cut === -1) return true;
    return ALWAYS_ON_PREFIX.test(token.slice(0, cut + 1));
  });
}

function utility(token: string) {
  return token.slice(token.lastIndexOf(':') + 1);
}

const CLIPPING = /^overflow(?:-[xy])?-(?:hidden|clip)$/;

function headerControls() {
  const header = document.querySelector('[data-sidebar="header"]');
  const actions = document.querySelector('[data-sidebar-header-actions]');
  if (!(header instanceof HTMLElement) || !(actions instanceof HTMLElement)) {
    throw new Error('sidebar header actions are not mounted');
  }
  const bell = actions.querySelector('[data-inbox-attention]');
  const toggle = screen.getByTestId('sidebar-rail-toggle');
  if (!(bell instanceof HTMLElement)) {
    throw new Error('bell trigger is missing');
  }
  return { header, actions, controls: { bell, toggle } };
}

/** The geometry that decides box, radius, and hit area. */
function geometry(element: Element) {
  const active = activeTokens(element);
  const pick = (pattern: RegExp) =>
    active.filter(token => pattern.test(token)).sort();
  const hasHitTarget44 =
    active.includes('before:h-11') && !active.includes('before:hidden');
  return {
    box: pick(/^(?:size|h|w|min-h|min-w)-/),
    radius: pick(/^rounded(?:-|$)/),
    hitArea: hasHitTarget44 ? '44px pseudo' : 'visible box',
  };
}

describe('sidebar header actions row', () => {
  afterEach(() => {
    document.cookie = 'sidebar:state=; path=/; max-age=0';
  });

  it('gives the bell and rail toggle one icon-button contract', () => {
    renderHeader();
    const { controls } = headerControls();
    const shapes = Object.fromEntries(
      Object.entries(controls).map(([name, element]) => [
        name,
        geometry(element),
      ])
    );
    // The Pen rail moves search out of the header into the rail's own
    // search row, so the header carries only the bell and the toggle.
    expect(shapes.toggle).toEqual(shapes.bell);
    expect(shapes.bell.box).toEqual(['size-7']);
    expect(shapes.bell.radius).toEqual(['rounded-md']);
  });

  it('draws every header glyph at the shared sidebar icon size', () => {
    renderHeader();
    const { controls } = headerControls();
    for (const [name, element] of Object.entries(controls)) {
      // A parent `[&_svg]:` size outranks the glyph's own class, so it must
      // agree with the shared token too (IconButton sm forces 14px).
      const parentGlyphSize = tokens(element).filter(token =>
        /^\[&_svg\]:(?:size|h|w)-/.test(token)
      );
      expect(
        parentGlyphSize.filter(
          token => token !== '[&_svg]:size-(--app-shell-sidebar-icon-size)'
        ),
        name
      ).toEqual([]);
      const glyphs = element.querySelectorAll('svg');
      expect(glyphs.length, name).toBeGreaterThan(0);
      for (const glyph of glyphs) {
        const glyphSize = activeTokens(glyph).filter(token =>
          /^(?:size|h|w)-/.test(token)
        );
        expect(glyphSize, name).toEqual([
          'size-(--app-shell-sidebar-icon-size)',
        ]);
      }
    }
  });

  it('pins the toggle to the rail inset and the bell to the far edge on the Pen rail', () => {
    renderHeader();
    const { actions, controls } = headerControls();
    const brandRow = actions.closest('[data-sidebar-brand-row]');
    expect(brandRow).toHaveClass('items-center');
    expect(actions).toHaveClass('items-center', 'sidebar-pen-header-bell');
    // Search is the sidebar's first content row, never part of the header.
    expect(
      actions
        .closest('[data-sidebar="header"]')
        ?.querySelector('[data-search-row], [data-app-search-trigger]')
    ).toBeNull();

    const toggleSlot = controls.toggle.closest(
      '[data-sidebar-header-toggle-slot]'
    );
    expect(toggleSlot).toHaveClass('sidebar-pen-header-toggle');

    // Both controls share one Pen action box, set once in the rail CSS.
    const css = readFileSync(
      join(process.cwd(), 'components/organisms/UnifiedSidebar.css'),
      'utf8'
    );
    expect(css).toMatch(
      /\.sidebar-pen-header-toggle\s*\{[^}]*inset-inline-start: var\(--space-2-5\);[^}]*width: var\(--sidebar-action-height\);/
    );
    expect(css).toMatch(
      /:is\(\.sidebar-pen-header-toggle button, \.sidebar-pen-header-bell a\)\s*\{[^}]*width: var\(--sidebar-action-height\);\s*height: var\(--sidebar-action-height\);/
    );
  });

  it('sizes the sidebar header like the content header so their rows share a center line', () => {
    renderHeader();
    const { header } = headerControls();
    // The content header is h-(--app-shell-header-height) and centers its
    // title; the sidebar header must match it with symmetric padding, or the
    // logo row drops below the page title (Tim, Nov 14).
    const active = activeTokens(header);
    expect(active).toContain('h-(--app-shell-header-height)');
    expect(active).toContain('justify-center');
    const vertical = active.filter(token => /^(?:pt|pb|py|mt|h)-/.test(token));
    expect(vertical.sort()).toEqual([
      'h-(--app-shell-header-height)',
      'py-0.5',
    ]);
  });

  it('never clips a focus ring between a header control and the sidebar header', () => {
    renderHeader();
    const { header, controls } = headerControls();
    for (const [name, element] of Object.entries(controls)) {
      const clippers: string[] = [];
      let node: Element | null = element.parentElement;
      while (node && node !== header.parentElement) {
        const clipping = activeTokens(node).filter(token =>
          CLIPPING.test(utility(token))
        );
        if (clipping.length > 0) {
          clippers.push(
            `${node.tagName.toLowerCase()}${
              node.getAttribute('data-sidebar')
                ? `[data-sidebar=${node.getAttribute('data-sidebar')}]`
                : ''
            } ${clipping.join(' ')}`
          );
        }
        node = node.parentElement;
      }
      expect(clippers, `${name} has a clipping ancestor`).toEqual([]);
    }
  });

  it('keeps the unread dot on the bell', () => {
    renderHeader({
      data: { inboxNavigation: { state: 'available', pendingCount: 3 } },
    });
    const { controls } = headerControls();
    expect(controls.bell).toHaveAttribute('href', APP_ROUTES.DASHBOARD);
    expect(controls.bell).toHaveAttribute('data-inbox-attention', 'available');
    expect(controls.bell).toHaveAccessibleName(/^Home — /);
    expect(controls.bell.querySelector('span.bg-accent')).not.toBeNull();
  });
});

describe('sidebar header brand', () => {
  afterEach(() => {
    document.cookie = 'sidebar:state=; path=/; max-age=0';
  });

  it('keeps the customer Pen rail header free of a brand word, glyph or popover', () => {
    renderHeader();
    const row = document.querySelector('[data-sidebar-brand-row]');
    // The Pen rail header holds only the toggle and the bell; the brand
    // word returns only where there is a workspace or identity to switch.
    expect(row).not.toHaveTextContent('Jovie');
    expect(row?.querySelector('[data-brand-variant]')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Ask Jovie' })
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('ask-jovie-trigger')).toBeNull();
  });

  it('keeps the admin Pen rail header free of brand wordmark and workspace menu', () => {
    renderHeader({ data: { isAdmin: true } });
    const row = document.querySelector('[data-sidebar-brand-row]');
    expect(row).not.toHaveTextContent('Jovie');
    expect(
      screen.queryByRole('button', { name: /Switch Workspace:/ })
    ).not.toBeInTheDocument();
    expect(row?.querySelector('svg.lucide-chevron-down')).toBeNull();
    expect(row?.querySelector('[data-brand-variant]')).toBeNull();
  });

  it('leaves only the collapse control in the icon rail header', () => {
    renderHeader({ open: false });
    const slot = document.querySelector('[data-sidebar-brand-slot]');
    expect(slot).not.toBeNull();
    expect(slot?.querySelector('[data-brand-variant]')).toBeNull();
    const css = readFileSync(
      join(process.cwd(), 'components/organisms/UnifiedSidebar.css'),
      'utf8'
    );
    expect(css).toMatch(
      /\.group\[data-collapsible="icon"\] \[data-sidebar-brand-slot\]\s*\{\s*display: none;/
    );
  });
});
