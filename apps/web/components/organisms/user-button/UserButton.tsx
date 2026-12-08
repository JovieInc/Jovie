'use client';
import { Button, CommonDropdown, PlainButton } from '@jovie/ui';
import { Sparkles } from 'lucide-react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DashboardDataContext } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { SHELL_RAIL_STAGE } from '@/components/shell/rail-motion';
import { Tooltip } from '@/components/shell/Tooltip';
import { APP_ROUTES } from '@/constants/routes';
import { useKeyboardShortcutsSafe } from '@/contexts/KeyboardShortcutsContext';
import { track } from '@/lib/analytics';
import {
  getCurrentAppShellWorkspace,
  getPermittedAppShellWorkspaces,
} from '@/lib/app-shell/workspaces';
import { useIsElectronRuntime } from '@/lib/desktop/electron-runtime';
import { useFeedbackMutation } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { isMoneyHidden } from '@/lib/workspace-lock/workspace-lock';
import { Icon } from '../../atoms/Icon';
import { Avatar } from '../../molecules/Avatar/Avatar';
import { useDesktopUpdateContext } from '../desktop-update/DesktopUpdateProvider';
import { ACCOUNT_MENU_ROW_CLASS } from './account-menu-row';
import type { UserButtonProps } from './types';
import {
  getFooterAccountTriggerProps,
  UserButtonLoadingPlaceholder,
  UserButtonTriggerAvatar,
} from './UserButtonLoading';
import {
  buildDropdownItems,
  sanitizeInstallUrl,
} from './user-button-dropdown-items';
import { useUserButton } from './useUserButton';

export { buildDesktopUpdateMenuItem } from './user-button-desktop-update-menu';

const DashboardFeedbackModal = dynamic(
  () =>
    import('@/features/dashboard/organisms/DashboardFeedbackModal').then(
      mod => ({
        default: mod.DashboardFeedbackModal,
      })
    ),
  { ssr: false, loading: () => null }
);

const USER_MENU_CONTENT_CLASS = 'w-80 max-w-[calc(100vw-1rem)]';
const USER_MENU_SIDEBAR_CONTENT_CLASS =
  'w-(--radix-dropdown-menu-trigger-width) min-w-60 max-w-[calc(100vw-1rem)]';
export const USER_MENU_MAX_HEIGHT =
  'var(--radix-dropdown-menu-content-available-height)';

export function UserButton({
  artist,
  profileHref,
  settingsHref,
  showUserInfo = false,
  calm = false,
  trigger,
  dockStatus,
  footerStatus,
}: UserButtonProps) {
  const pathname = usePathname();
  const router = useRouter();
  const dashboardData = useContext(DashboardDataContext);
  const permittedWorkspaces = useMemo(
    () =>
      getPermittedAppShellWorkspaces({
        isAdmin: Boolean(dashboardData?.isAdmin),
      }),
    [dashboardData?.isAdmin]
  );
  const showWorkspaceLock = getCurrentAppShellWorkspace(pathname).id === 'ov';
  const keyboardShortcuts = useKeyboardShortcutsSafe();
  const isElectronRuntime = useIsElectronRuntime();
  const desktopUpdate = useDesktopUpdateContext();
  const { mutateAsync: submitFeedback } = useFeedbackMutation();
  const [moneyHidden, setMoneyHiddenState] = useState(false);
  const [iosAlphaAccess, setIOSAlphaAccess] = useState<{
    hasAccess: boolean;
    installUrl: string | null;
  }>({
    hasAccess: false,
    installUrl: null,
  });
  const handleFeedbackSubmit = useCallback(
    async (feedback: string) => {
      const trimmedFeedback = feedback.trim();

      await submitFeedback({
        message: trimmedFeedback,
        source: 'dashboard_sidebar',
        pathname:
          globalThis.window === undefined ? null : globalThis.location.pathname,
      });

      track('feedback_submitted', {
        feedback: trimmedFeedback,
        source: 'dashboard_sidebar',
        method: 'custom_modal',
        character_count: trimmedFeedback.length,
      });
    },
    [submitFeedback]
  );
  const {
    isLoaded,
    user,
    isMenuOpen,
    setIsMenuOpen,
    isFeedbackOpen,
    setIsFeedbackOpen,
    billingStatus,
    userInfo,
    menuActions,
  } = useUserButton({ artist, profileHref, settingsHref });

  const {
    handleManageBilling,
    handleProfile,
    handleSettings,
    handleSignOut,
    handleUpgrade,
    loading,
  } = menuActions;

  const {
    userImageUrl,
    displayName,
    userInitials,
    formattedUsername,
    contactEmail,
  } = userInfo;

  const handleHelp = useCallback(() => {
    window.open(APP_ROUTES.SUPPORT, '_blank', 'noopener,noreferrer');
    setIsMenuOpen(false);
  }, [setIsMenuOpen]);

  useEffect(() => {
    setMoneyHiddenState(isMoneyHidden());
  }, []);

  useEffect(() => {
    if (!isElectronRuntime || !isLoaded || !user) {
      setIOSAlphaAccess({ hasAccess: false, installUrl: null });
      return;
    }

    let isActive = true;

    async function loadIOSAlphaAccess() {
      try {
        const response = await fetch('/api/mobile/v1/ios-access', {
          cache: 'no-store',
        });
        if (!response.ok) {
          if (isActive) {
            setIOSAlphaAccess({ hasAccess: false, installUrl: null });
          }
          return;
        }

        const payload = (await response.json()) as {
          hasAccess?: unknown;
          installUrl?: unknown;
        };
        if (!isActive) return;

        setIOSAlphaAccess({
          hasAccess: payload.hasAccess === true,
          installUrl: sanitizeInstallUrl(payload.installUrl),
        });
      } catch {
        if (isActive) {
          setIOSAlphaAccess({ hasAccess: false, installUrl: null });
        }
      }
    }

    void loadIOSAlphaAccess();

    return () => {
      isActive = false;
    };
  }, [isElectronRuntime, isLoaded, user]);

  if (!isLoaded || !user) {
    if (trigger) {
      return (
        <div data-testid='user-button-loading' className='contents'>
          <CommonDropdown
            variant='dropdown'
            items={[]}
            trigger={trigger}
            align='start'
            open={isMenuOpen}
            onOpenChange={setIsMenuOpen}
            disabled
            contentClassName={USER_MENU_CONTENT_CLASS}
            maxHeight={USER_MENU_MAX_HEIGHT}
          />
        </div>
      );
    }

    return (
      <UserButtonLoadingPlaceholder
        showUserInfo={showUserInfo}
        calm={calm}
        footer={Boolean(footerStatus)}
      />
    );
  }

  const dropdownItems = buildDropdownItems({
    billingStatus,
    loading,
    userImageUrl,
    displayName,
    userInitials,
    formattedUsername,
    contactEmail,
    handleProfile,
    handleHelp,
    handleSettings,
    iosAlphaAccess,
    usageStatsUrl: APP_ROUTES.SETTINGS_USAGE,
    handleManageBilling,
    handleUpgrade,
    upgradeLabel: menuActions.upgradeLabel,
    handleSignOut,
    setIsFeedbackOpen,
    handleOpenShortcuts: keyboardShortcuts?.open,
    isElectronRuntime,
    moneyHidden,
    showWorkspaceLock,
    permittedWorkspaces,
    pathname,
    desktopUpdate,
  });

  if (footerStatus?.update?.href) {
    const { label, href } = footerStatus.update;
    dropdownItems.unshift({
      type: 'action',
      id: 'sidebar-presence-update',
      label,
      icon: Sparkles,
      onClick: () => {
        router.push(href);
      },
      className: ACCOUNT_MENU_ROW_CLASS,
    });
  }

  const triggerElement =
    trigger ??
    (footerStatus ? (
      <PlainButton
        {...getFooterAccountTriggerProps({
          userImageUrl,
          displayName,
          footerStatus,
          dockStatus,
        })}
      />
    ) : showUserInfo ? (
      <PlainButton
        type='button'
        className={cn(
          'relative group/user-button flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:size-7 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:p-0',
          // name only (no workspace subtitle line). The 44px touch target is
          // an invisible hit container, not the visible row height (DS
          // Foundation V1 touch-target rule) — enlarge before:, not h-8.
          // nav icon column and the name starts on the nav label edge.
          calm &&
            'relative h-8 px-0 gap-2 before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 before:content-[""]'
        )}
      >
        {dockStatus ? (
          <span className='sr-only'>Open user menu · {dockStatus.label} </span>
        ) : null}
        {dockStatus?.badges}
        <UserButtonTriggerAvatar
          calm={calm}
          src={userImageUrl}
          name={displayName || userInitials}
          alt={displayName || 'User avatar'}
        />
        <div
          data-user-button-display-name
          className={cn('min-w-0 flex-1', SHELL_RAIL_STAGE)}
        >
          <p
            title={displayName}
            className={cn(
              'truncate text-sidebar-item-foreground',
              calm
                ? 'text-(length:--text-2xs) font-semibold'
                : 'text-app font-normal'
            )}
          >
            {displayName}
          </p>
        </div>
        <Icon
          name='ChevronRight'
          data-user-button-chevron
          data-state={isMenuOpen ? 'open' : 'closed'}
          className={cn(
            'size-3 text-sidebar-item-icon transition duration-subtle motion-reduce:transition-none group-data-[collapsible=icon]:hidden',
            // Open state: the chevron stays visible and turns to point up,
            // the way the menu opens from the sidebar footer.
            isMenuOpen
              ? '-rotate-90 opacity-100'
              : 'opacity-0 group-hover/user-button:opacity-100 group-focus-visible/user-button:opacity-100'
          )}
          aria-hidden='true'
        />
      </PlainButton>
    ) : (
      <Button
        variant='ghost'
        size='icon'
        className='h-10 w-10 rounded-full border border-sidebar-border bg-sidebar-surface hover:bg-sidebar-surface-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-sidebar-ring/40'
      >
        <Avatar
          src={userImageUrl}
          alt={displayName || 'User avatar'}
          name={displayName || userInitials}
          size='sm'
          className='shrink-0 ring-0 shadow-none'
        />
        <span className='sr-only'>Open user menu</span>
      </Button>
    ));

  const isSidebarRow = showUserInfo && !trigger;
  const dropdown = (
    <CommonDropdown
      variant='dropdown'
      items={dropdownItems}
      trigger={triggerElement}
      align={trigger || showUserInfo ? 'start' : 'end'}
      side={isSidebarRow ? 'top' : 'bottom'}
      open={isMenuOpen}
      onOpenChange={setIsMenuOpen}
      contentClassName={
        isSidebarRow ? USER_MENU_SIDEBAR_CONTENT_CLASS : USER_MENU_CONTENT_CLASS
      }
      maxHeight={USER_MENU_MAX_HEIGHT}
    />
  );

  return (
    <div data-testid='user-button-loaded' className='contents'>
      <Tooltip
        label={dockStatus?.label ?? 'Open user menu'}
        side='right'
        open={dockStatus ? undefined : false}
      >
        <span
          className={cn('inline-flex min-w-0', showUserInfo && 'w-full flex-1')}
        >
          {dropdown}
        </span>
      </Tooltip>
      <DashboardFeedbackModal
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
        onSubmit={handleFeedbackSubmit}
      />
    </div>
  );
}
