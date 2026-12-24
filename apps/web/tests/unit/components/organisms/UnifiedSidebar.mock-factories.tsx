import {
  type ComponentPropsWithoutRef,
  forwardRef,
  type ReactNode,
} from 'react';
import { vi } from 'vitest';

// Shared state and mock factories for the UnifiedSidebar test files. Each test
// file keeps its own vi.mock lines (they hoist per file) and points them here.

export const unifiedPathnameMock = vi.fn(() => '/app');
export const electronRuntimeMock = { isElectronRuntime: true };
export const signOutMock = vi.fn();
export const userButtonPropsMock = vi.fn();
export const nowPlayingBridgePropsMock = vi.fn();

// Expose the Next Link contract without starting a router in jsdom.
export function nextLinkMock() {
  return {
    default: forwardRef<
      HTMLAnchorElement,
      ComponentPropsWithoutRef<'a'> & { readonly prefetch?: boolean }
    >(function TestLink({ prefetch, ...props }, ref) {
      return <a {...props} data-prefetch={String(prefetch)} ref={ref} />;
    }),
  };
}

export function nextNavigationMock() {
  return {
    usePathname: () => unifiedPathnameMock(),
    useSearchParams: () => new URLSearchParams(),
    useParams: () => ({}),
    useRouter: () => ({
      push: vi.fn(),
      replace: vi.fn(),
      back: vi.fn(),
    }),
  };
}

export function electronBridgeMock(
  original: typeof import('@/lib/desktop/electron-bridge')
) {
  return {
    ...original,
    isElectronRuntime: () =>
      document.documentElement.dataset.desktopRuntime === 'electron' ||
      electronRuntimeMock.isElectronRuntime,
    useIsElectronRuntime: () => electronRuntimeMock.isElectronRuntime,
  };
}

export function clerkSafeMock() {
  return { useAuthSafe: () => ({ signOut: signOutMock }) };
}

/** Records the rail/bell ownership the sidebar hands to the shared nav. */
export const dashboardNavPropsMock = vi.fn();

export function dashboardNavMock() {
  return {
    DashboardNav: ({
      children,
      penRail,
      headerOwnsInbox,
    }: {
      readonly children?: ReactNode;
      readonly penRail?: boolean;
      readonly headerOwnsInbox?: boolean;
      readonly canSwitchWorkspaces?: boolean;
    }) => {
      dashboardNavPropsMock({ headerOwnsInbox, penRail });
      return (
        <div data-testid='dashboard-nav'>
          {penRail ? <button type='button'>Search Sidebar</button> : children}
        </div>
      );
    },
  };
}

export function headerSearchSurfaceMock() {
  return {
    HeaderSearchSurfaceFromContext: () => (
      <button type='button'>Search Sidebar</button>
    ),
  };
}

export async function userButtonMock() {
  return {
    UserButton: (props: {
      readonly showUserInfo?: boolean;
      readonly footerStatus?: { readonly mark?: ReactNode };
      readonly canSwitchWorkspaces?: boolean;
    }) => {
      userButtonPropsMock(props);
      return props.footerStatus || props.showUserInfo ? (
        <button
          type='button'
          data-testid='user-button'
          data-sidebar-account=''
          aria-label='Tim White account'
        >
          {props.footerStatus?.mark ?? (
            <span
              className='sidebar-footer-mark'
              data-testid='footer-avatar'
              data-seam=''
            />
          )}
        </button>
      ) : (
        <div data-testid='user-button' />
      );
    },
  };
}

// Footer only, like the real bridge: the dock cards and the O. The real O is
// rendered so tests can assert where it sits and that there is exactly one.
export async function sidebarDockBridgeMock() {
  const { SidebarOPresence } = await import(
    '@/components/shell/SidebarOPresence'
  );
  const { UserButton } = await import('@/components/organisms/user-button');
  return {
    SidebarDockBridge: (props: {
      readonly collapsed: boolean;
      readonly penRail?: boolean;
      readonly canSwitchWorkspaces?: boolean;
      readonly showEditorial?: boolean;
      readonly profileHref?: string;
      readonly userState?: { readonly hasClaimedHandle: boolean };
      readonly oHref?: string;
      readonly variant?: 'jovie' | 'ov';
    }) => {
      nowPlayingBridgePropsMock({
        collapsed: props.collapsed,
        userState: props.userState,
        oHref: props.oHref,
      });
      return (
        <>
          {props.showEditorial === false ? null : (
            <div data-sidebar-dock='true' className='shrink-0'>
              <button type='button' data-testid='update-available-pill'>
                Update
              </button>
              <div data-testid='sidebar-whats-new' />
              <div data-testid='sidebar-now-playing-bridge' />
            </div>
          )}
          <SidebarOPresence
            href={props.oHref}
            variant={props.variant}
            account={status => (
              <UserButton
                footerStatus={status}
                canSwitchWorkspaces={props.canSwitchWorkspaces}
                profileHref={props.profileHref}
                showUserInfo
              />
            )}
          />
        </>
      );
    },
  };
}
