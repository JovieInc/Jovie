'use client';

import type { CommonDropdownItem, CommonDropdownSubmenu } from '@jovie/ui';
import { getInitials } from '@jovie/ui';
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
import { getWeeklyUsageModel } from '@/lib/chat-usage/metrics';
import { isCookieBannerRequiredFromCookieString } from '@/lib/cookies/consent-regions';
import type { DesktopUpdateViewState } from '@/lib/desktop/desktop-updates';
import {
  getEffectivePlan,
  getPlanDisplayName,
} from '@/lib/entitlements/registry';
import { env } from '@/lib/env-client';
import { GLYPH_CMD, GLYPH_OPT, GLYPH_SHIFT } from '@/lib/keyboard-shortcuts';
import { useChatUsageQuery } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { setMoneyHidden } from '@/lib/workspace-lock/workspace-lock';
import {
  ACCOUNT_MENU_HEADER_ROW_CLASS,
  AccountMenuHeader,
} from './AccountMenuHeader';
import { AccountMenuShortcut } from './AccountMenuShortcut';
import styles from './account-menu.module.css';
import {
  ACCOUNT_MENU_LABELS,
  ACCOUNT_MENU_ROW_CLASS,
} from './account-menu-row';
import { buildWorkspaceSwitcherSubmenu } from './account-menu-workspace-switcher';
import {
  HideEarningsMenuRow,
  hideEarningsAccessibleName,
} from './HideEarningsMenuRow';
import { BillingLoadingRow } from './UserButtonLoading';
import { buildDesktopUpdateMenuItem } from './user-button-desktop-update-menu';

export interface BuildDropdownItemsParams {
  billingStatus: {
    loading: boolean;
    isPro: boolean;
    plan?: string | null;
    trialEndsAt?: string | null;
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
  handleProfile: () => void;
  handleHelp: () => void;
  handleSettings: () => void;
  iosAlphaAccess: {
    hasAccess: boolean;
    installUrl: string | null;
  };
  handleManageBilling: () => void;
  handleUpgrade: () => void;
  handleSignOut: () => void;
  setIsFeedbackOpen: (open: boolean) => void;
  handleOpenShortcuts?: () => void;
  isElectronRuntime: boolean;
  moneyHidden: boolean;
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

function UsageWarning() {
  const { data, error } = useChatUsageQuery({ enabled: !env.IS_E2E });
  const usage =
    data && !data._stale && !error ? getWeeklyUsageModel(data) : null;
  if (!usage || usage.used <= usage.limit * 0.8) return null;
  return (
    <div className={cn(styles.detail, 'ps-8 pb-1')}>
      Usage remaining · {usage.remainingPercent}%
    </div>
  );
}

export function buildDropdownItems({
  billingStatus,
  loading,
  userImageUrl,
  displayName,
  userInitials,
  formattedUsername,
  handleProfile,
  handleHelp,
  handleSettings,
  iosAlphaAccess,
  handleManageBilling,
  handleUpgrade,
  handleSignOut,
  setIsFeedbackOpen,
  handleOpenShortcuts,
  isElectronRuntime,
  moneyHidden,
  permittedWorkspaces,
  pathname,
  desktopUpdate,
}: BuildDropdownItemsParams): CommonDropdownItem[] {
  const updateItems = desktopUpdate
    ? buildDesktopUpdateMenuItem(desktopUpdate.state, desktopUpdate.openModal)
    : [];
  const activeTrial =
    !billingStatus.isPro &&
    billingStatus.trialEndsAt &&
    Date.parse(billingStatus.trialEndsAt) > Date.now();
  const planName = billingStatus.loading
    ? null
    : getPlanDisplayName(
        activeTrial
          ? 'trial'
          : getEffectivePlan(billingStatus.plan ?? 'pro', billingStatus.isPro)
      );
  const items: CommonDropdownItem[] = [
    {
      type: 'action',
      id: 'profile-card',
      label: [
        'Open profile for',
        !userImageUrl && getInitials(displayName || userInitials),
        displayName,
        [formattedUsername, planName].filter(Boolean).join(' · '),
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
          planName={planName}
        />
      ),
    },
    {
      type: 'action',
      id: 'settings',
      label: ACCOUNT_MENU_LABELS.settings,
      icon: Settings,
      onClick: handleSettings,
      className: ACCOUNT_MENU_ROW_CLASS,
      trailing: <AccountMenuShortcut keys={['G', 'S']} />,
    },
  ];
  // Add billing item based on status
  if (billingStatus.loading) {
    items.push({
      type: 'custom',
      id: 'billing-loading',
      render: () => <BillingLoadingRow />,
    });
  } else if (billingStatus.isPro) {
    items.push({
      type: 'action',
      id: 'manage-billing',
      label: loading.manageBilling ? 'Opening…' : ACCOUNT_MENU_LABELS.billing,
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
      label: loading.upgrade ? 'Opening…' : ACCOUNT_MENU_LABELS.upgrade,
      icon: Sparkles,
      onClick: handleUpgrade,
      disabled: loading.upgrade,
      className: cn(
        ACCOUNT_MENU_ROW_CLASS,
        'disabled:cursor-not-allowed disabled:opacity-70'
      ),
    });
  }

  if (!billingStatus.loading)
    items.push({
      type: 'custom',
      id: 'usage-warning',
      render: () => <UsageWarning />,
    });
  items.push({
    type: 'action',
    id: 'toggle-money',
    label: hideEarningsAccessibleName(moneyHidden),
    onClick: () => setMoneyHidden(!moneyHidden),
    className: ACCOUNT_MENU_ROW_CLASS,
    content: <HideEarningsMenuRow hidden={moneyHidden} />,
  });

  const workspaceSwitcher = buildWorkspaceSwitcherSubmenu({
    permittedWorkspaces,
    pathname,
  });
  if (workspaceSwitcher) {
    items.push(workspaceSwitcher);
  }

  const help: CommonDropdownItem[] = [
    {
      type: 'action',
      id: 'help-center',
      label: ACCOUNT_MENU_LABELS.helpCenter,
      icon: LifeBuoy,
      onClick: handleHelp,
      className: ACCOUNT_MENU_ROW_CLASS,
    },
    ...updateItems.filter(item => item.type !== 'separator'),
  ];
  if (handleOpenShortcuts) {
    help.push({
      type: 'action',
      id: 'keyboard-shortcuts',
      label: ACCOUNT_MENU_LABELS.shortcuts,
      icon: Keyboard,
      className: ACCOUNT_MENU_ROW_CLASS,
      onClick: handleOpenShortcuts,
      trailing: <AccountMenuShortcut keys={[GLYPH_CMD, '/']} />,
    });
  }

  if (!isElectronRuntime) {
    help.push({
      type: 'action' as const,
      id: 'download-desktop',
      label: ACCOUNT_MENU_LABELS.mac,
      icon: Monitor,
      onClick: () => {
        window.open(APP_ROUTES.DOWNLOAD, '_blank', 'noopener,noreferrer');
      },
      className: ACCOUNT_MENU_ROW_CLASS,
    });
  }

  if (iosAlphaAccess.hasAccess) {
    help.push({
      type: 'action',
      id: 'download-ios',
      label: ACCOUNT_MENU_LABELS.ios,
      icon: Smartphone,
      onClick: () => {
        const href =
          sanitizeInstallUrl(iosAlphaAccess.installUrl) ?? APP_ROUTES.DOWNLOAD;
        window.open(href, '_blank', 'noopener,noreferrer');
      },
      className: ACCOUNT_MENU_ROW_CLASS,
    });
  }

  const legal: CommonDropdownItem[] = [];
  // Add legal page links
  legal.push(
    {
      type: 'action',
      id: 'privacy-policy',
      label: ACCOUNT_MENU_LABELS.privacy,
      icon: Shield,
      onClick: () =>
        window.open(APP_ROUTES.LEGAL_PRIVACY, '_blank', 'noopener,noreferrer'),
    },
    {
      type: 'action',
      id: 'terms-of-service',
      label: ACCOUNT_MENU_LABELS.terms,
      icon: FileCheck2,
      onClick: () =>
        window.open(APP_ROUTES.LEGAL_TERMS, '_blank', 'noopener,noreferrer'),
    },
    {
      type: 'action',
      id: 'cookie-policy',
      label: ACCOUNT_MENU_LABELS.cookies,
      icon: Cookie,
      onClick: () =>
        window.open(APP_ROUTES.LEGAL_COOKIES, '_blank', 'noopener,noreferrer'),
    }
  );

  // Only show Cookie settings in GDPR-regulated regions, matching footer behavior
  const ccRequired =
    typeof document !== 'undefined' &&
    isCookieBannerRequiredFromCookieString(document.cookie);
  if (ccRequired) {
    legal.push({
      type: 'action',
      id: 'cookie-settings',
      label: ACCOUNT_MENU_LABELS.cookieSettings,
      icon: Settings,
      onClick: () =>
        globalThis.dispatchEvent(new CustomEvent('jv:cookie:open')),
    });
  }

  const privacy: CommonDropdownSubmenu = {
    type: 'submenu',
    contentClassName: styles.surface,
    id: 'privacy-and-terms',
    label: ACCOUNT_MENU_LABELS.legal,
    icon: BookOpen,
    className: ACCOUNT_MENU_ROW_CLASS,
    items: legal.map(item =>
      item.type === 'action'
        ? { ...item, className: ACCOUNT_MENU_ROW_CLASS }
        : item
    ),
  };

  help.push(
    {
      type: 'action',
      id: 'feedback',
      label: ACCOUNT_MENU_LABELS.feedback,
      icon: MessageSquare,
      onClick: () => setIsFeedbackOpen(true),
      className: ACCOUNT_MENU_ROW_CLASS,
    },
    privacy
  );
  items.push(
    {
      type: 'submenu',
      contentClassName: styles.surface,
      id: 'help',
      label: ACCOUNT_MENU_LABELS.help,
      icon: LifeBuoy,
      items: help,
      className: cn(ACCOUNT_MENU_ROW_CLASS, styles.help),
    },
    {
      type: 'action',
      id: 'sign-out',
      label: loading.signOut ? 'Signing out…' : ACCOUNT_MENU_LABELS.signOut,
      icon: LogOut,
      onClick: handleSignOut,
      disabled: loading.signOut,
      className: cn(
        ACCOUNT_MENU_ROW_CLASS,
        'disabled:cursor-not-allowed disabled:opacity-60'
      ),
      trailing: <AccountMenuShortcut keys={[GLYPH_OPT, GLYPH_SHIFT, 'Q']} />,
    }
  );

  return items;
}
