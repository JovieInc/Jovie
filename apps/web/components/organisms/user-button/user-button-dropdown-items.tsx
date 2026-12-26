'use client';

import type { CommonDropdownItem, CommonDropdownSubmenu } from '@jovie/ui';
import {
  getInitials,
  INSET_PANEL_SECTION_LABEL,
  INSET_PANEL_SEPARATOR,
} from '@jovie/ui';
import {
  BookOpen,
  Cookie,
  CreditCard,
  FileCheck2,
  Keyboard,
  LifeBuoy,
  LogOut,
  MessageSquare,
  Monitor,
  Settings,
  Shield,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { APP_ROUTES } from '@/constants/routes';
import type { CanonicalAppShellWorkspace } from '@/lib/app-shell/workspaces';
import { isCookieBannerRequiredFromCookieString } from '@/lib/cookies/consent-regions';
import type { DesktopUpdateViewState } from '@/lib/desktop/desktop-updates';
import { GLYPH_CMD, GLYPH_OPT, GLYPH_SHIFT } from '@/lib/keyboard-shortcuts';
import { cn } from '@/lib/utils';
import { setMoneyHidden } from '@/lib/workspace-lock/workspace-lock';
import {
  ACCOUNT_MENU_HEADER_ROW_CLASS,
  AccountMenuHeader,
} from './AccountMenuHeader';
import { AccountMenuShortcut } from './AccountMenuShortcut';
import { ACCOUNT_MENU_ROW_CLASS } from './account-menu-row';
import { buildWorkspaceSwitcherSubmenu } from './account-menu-workspace-switcher';
import { DesktopReleaseIdentity } from './desktop-release-identity.lazy';
import {
  HideEarningsMenuRow,
  hideEarningsAccessibleName,
} from './HideEarningsMenuRow';
import { OviePrivacyLockControl } from './OviePrivacyLockControl';
import { ensurePrivacyLockCanBeEnabled } from './privacy-lock-readiness.lazy';
import { UsageMenuItem } from './UsageMenuItem';
import { BillingLoadingRow } from './UserButtonLoading';
import { buildDesktopUpdateMenuItem } from './user-button-desktop-update-menu';

export interface BuildDropdownItemsParams {
  billingStatus: {
    loading: boolean;
    isPro: boolean | undefined;
  };
  loading: {
    manageBilling: boolean;
    upgrade: boolean;
    signOut: boolean;
  };
  userImageUrl: string | undefined;
  displayName: string;
  userInitials: string;
  formattedUsername: string | null;
  contactEmail: string | undefined;
  handleProfile: () => void;
  handleHelp: () => void;
  handleSettings: () => void;
  iosAlphaAccess: {
    hasAccess: boolean;
    installUrl: string | null;
  };
  usageStatsUrl: string;
  handleManageBilling: () => void;
  handleUpgrade: () => void;
  upgradeLabel: string;
  handleSignOut: () => void;
  setIsFeedbackOpen: (open: boolean) => void;
  handleOpenShortcuts?: () => void;
  isElectronRuntime: boolean;
  moneyHidden: boolean;
  showWorkspaceLock: boolean;
  permittedWorkspaces: readonly CanonicalAppShellWorkspace[];
  pathname: string | null;
  desktopUpdate?: {
    state: DesktopUpdateViewState;
    openModal: () => void;
  } | null;
}

export function sanitizeInstallUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;

  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function buildDropdownItems({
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
  usageStatsUrl,
  handleManageBilling,
  handleUpgrade,
  upgradeLabel,
  handleSignOut,
  setIsFeedbackOpen,
  handleOpenShortcuts,
  isElectronRuntime,
  moneyHidden,
  showWorkspaceLock,
  permittedWorkspaces,
  pathname,
  desktopUpdate,
}: BuildDropdownItemsParams): CommonDropdownItem[] {
  const updateItems = desktopUpdate
    ? buildDesktopUpdateMenuItem(desktopUpdate.state, desktopUpdate.openModal)
    : [];
  const items: CommonDropdownItem[] = [
    ...updateItems,
    {
      type: 'action',
      id: 'profile-card',
      label: [
        'Open profile for',
        !userImageUrl && getInitials(displayName || userInitials),
        displayName,
        billingStatus.isPro && 'Pro',
        formattedUsername ?? contactEmail,
      ]
        .filter(Boolean)
        .join(' '),
      onClick: handleProfile,
      className: ACCOUNT_MENU_HEADER_ROW_CLASS,
      content: (
        <AccountMenuHeader
          displayName={displayName}
          userInitials={userInitials}
          userImageUrl={userImageUrl}
          formattedUsername={formattedUsername}
          contactEmail={contactEmail}
          isPro={billingStatus.isPro === true}
        />
      ),
    },
    {
      type: 'separator',
      id: 'sep-1',
      className: INSET_PANEL_SEPARATOR,
    },
    {
      type: 'action',
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      onClick: handleSettings,
      className: ACCOUNT_MENU_ROW_CLASS,
      trailing: <AccountMenuShortcut keys={['G', 'S']} />,
    },
    {
      type: 'custom',
      id: 'usage-menu',
      render: () => (
        <UsageMenuItem
          role='menuitem'
          usageStatsUrl={usageStatsUrl}
          onUpgrade={billingStatus.isPro === false ? handleUpgrade : undefined}
          upgradeLabel={upgradeLabel}
          isUpgradeLoading={loading.upgrade}
        />
      ),
    },
  ];

  const workspaceSwitcher = buildWorkspaceSwitcherSubmenu({
    permittedWorkspaces,
    pathname,
  });
  if (workspaceSwitcher) {
    items.push(workspaceSwitcher);
  }

  if (iosAlphaAccess.hasAccess) {
    items.push({
      type: 'action',
      id: 'download-ios',
      label: 'Install iOS Alpha',
      icon: Smartphone,
      onClick: () => {
        const href =
          sanitizeInstallUrl(iosAlphaAccess.installUrl) ?? APP_ROUTES.DOWNLOAD;
        window.open(href, '_blank', 'noopener,noreferrer');
      },
      className: ACCOUNT_MENU_ROW_CLASS,
    });
  }

  if (!isElectronRuntime) {
    items.push({
      type: 'action' as const,
      id: 'download-desktop',
      label: 'Download Desktop App',
      icon: Monitor,
      onClick: () => {
        window.open(APP_ROUTES.DOWNLOAD, '_blank', 'noopener,noreferrer');
      },
      className: ACCOUNT_MENU_ROW_CLASS,
    });
  }

  // Add "Learn More" submenu with keyboard shortcuts and legal links
  const learnMoreItems: CommonDropdownItem[] = [];

  if (handleOpenShortcuts) {
    learnMoreItems.push({
      type: 'action',
      id: 'keyboard-shortcuts',
      label: 'Keyboard Shortcuts',
      icon: Keyboard,
      onClick: handleOpenShortcuts,
      trailing: <AccountMenuShortcut keys={[GLYPH_CMD, '/']} />,
    });
  }

  // Add legal page links
  learnMoreItems.push(
    {
      type: 'action',
      id: 'privacy-policy',
      label: 'Privacy Policy',
      icon: Shield,
      onClick: () =>
        window.open(APP_ROUTES.LEGAL_PRIVACY, '_blank', 'noopener,noreferrer'),
    },
    {
      type: 'action',
      id: 'terms-of-service',
      label: 'Terms Of Service',
      icon: FileCheck2,
      onClick: () =>
        window.open(APP_ROUTES.LEGAL_TERMS, '_blank', 'noopener,noreferrer'),
    },
    {
      type: 'action',
      id: 'cookie-policy',
      label: 'Cookie Policy',
      icon: Cookie,
      onClick: () =>
        window.open(APP_ROUTES.LEGAL_COOKIES, '_blank', 'noopener,noreferrer'),
    }
  );

  // Only show Cookie Settings in GDPR-regulated regions, matching footer behavior
  const ccRequired =
    typeof document !== 'undefined' &&
    isCookieBannerRequiredFromCookieString(document.cookie);
  if (ccRequired) {
    learnMoreItems.push({
      type: 'action',
      id: 'cookie-settings',
      label: 'Cookie Settings',
      icon: Settings,
      onClick: () =>
        globalThis.dispatchEvent(new CustomEvent('jv:cookie:open')),
    });
  }

  const learnMoreSubmenu: CommonDropdownSubmenu = {
    type: 'submenu',
    id: 'learn-more',
    label: 'Learn More',
    icon: BookOpen,
    className: ACCOUNT_MENU_ROW_CLASS,
    items: learnMoreItems.map(item =>
      item.type === 'action'
        ? { ...item, className: ACCOUNT_MENU_ROW_CLASS }
        : item
    ),
  };

  // Add billing item based on status
  if (billingStatus.loading) {
    items.push({
      type: 'custom',
      id: 'billing-loading',
      render: () => <BillingLoadingRow />,
    });
  } else if (billingStatus.isPro === undefined) {
    items.push({
      type: 'custom',
      id: 'billing-unavailable',
      render: () => <span role='status'>Billing unavailable</span>,
    });
  } else if (billingStatus.isPro) {
    items.push({
      type: 'action',
      id: 'manage-billing',
      label: loading.manageBilling ? 'Opening…' : 'Manage Billing',
      icon: CreditCard,
      onClick: handleManageBilling,
      disabled: loading.manageBilling,
      className: cn(
        ACCOUNT_MENU_ROW_CLASS,
        'disabled:cursor-not-allowed disabled:opacity-70'
      ),
    });
  } else {
    items.push({
      type: 'action',
      id: 'upgrade',
      label: loading.upgrade ? 'Opening…' : upgradeLabel,
      icon: Sparkles,
      onClick: handleUpgrade,
      disabled: loading.upgrade,
      className: cn(
        ACCOUNT_MENU_ROW_CLASS,
        'disabled:cursor-not-allowed disabled:opacity-70'
      ),
    });
  }

  // Ovie privacy lock is opt-in and server-owned; money visibility remains a
  // separate customer preference.
  items.push(
    ...(showWorkspaceLock
      ? [
          {
            type: 'custom' as const,
            id: 'ovie-privacy-lock' as const,
            render: () => (
              <OviePrivacyLockControl
                ensurePrivacyLockCanBeEnabled={ensurePrivacyLockCanBeEnabled}
              />
            ),
          },
        ]
      : []),
    {
      type: 'action',
      id: 'toggle-money',
      label: hideEarningsAccessibleName(moneyHidden),
      onClick: () => setMoneyHidden(!moneyHidden),
      className: ACCOUNT_MENU_ROW_CLASS,
      content: <HideEarningsMenuRow hidden={moneyHidden} />,
    }
  );

  // Add feedback, version info, and sign out.
  // Version is now shown to all users (moved from admin-only sidebar footer).
  items.push(
    {
      type: 'separator',
      id: 'sep-support',
      className: INSET_PANEL_SEPARATOR,
    },
    {
      type: 'action',
      id: 'help',
      label: 'Help',
      icon: LifeBuoy,
      onClick: handleHelp,
      className: ACCOUNT_MENU_ROW_CLASS,
    },
    learnMoreSubmenu,
    {
      type: 'action',
      id: 'feedback',
      label: 'Send Feedback',
      icon: MessageSquare,
      onClick: () => setIsFeedbackOpen(true),
      className: ACCOUNT_MENU_ROW_CLASS,
    },
    {
      type: 'separator',
      id: 'sep-2',
      className: INSET_PANEL_SEPARATOR,
    },
    {
      type: 'action',
      id: 'sign-out',
      label: loading.signOut ? 'Signing Out…' : 'Sign Out',
      icon: LogOut,
      onClick: handleSignOut,
      disabled: loading.signOut,
      className: cn(
        ACCOUNT_MENU_ROW_CLASS,
        'disabled:cursor-not-allowed disabled:opacity-60'
      ),
      trailing: <AccountMenuShortcut keys={[GLYPH_OPT, GLYPH_SHIFT, 'Q']} />,
    },
    {
      type: 'custom',
      id: 'version',
      render: () => (
        <div
          className={cn(INSET_PANEL_SECTION_LABEL, 'select-none font-normal')}
          data-testid='app-build-diagnostics'
          aria-hidden='true'
        >
          {isElectronRuntime ? (
            <DesktopReleaseIdentity />
          ) : (
            <span className='truncate'>
              Version {process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0'}
              {process.env.NEXT_PUBLIC_BUILD_SHA
                ? ` (${process.env.NEXT_PUBLIC_BUILD_SHA})`
                : ''}
            </span>
          )}
        </div>
      ),
    }
  );

  return items;
}
