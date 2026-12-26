'use client';

import {
  getInitials,
  INSET_PANEL_ICON_COLUMN,
  INSET_PANEL_ROW_LAYOUT,
} from '@jovie/ui';
import { BrandLogo } from '@/components/atoms/BrandLogo';
import {
  SHELL_RAIL_ICON_BOX,
  SHELL_RAIL_STAGE,
} from '@/components/shell/rail-motion';
import {
  SIDEBAR_ENTRY_ICON_SLOT_CLASS,
  SIDEBAR_ENTRY_ROW_CLASS,
} from '@/components/shell/sidebar-optical';
import { cn } from '@/lib/utils';
import { Icon } from '../../atoms/Icon';
import { Avatar } from '../../molecules/Avatar/Avatar';
import { ACCOUNT_LOADING_FILL } from './account-loading-fill';
import type { UserButtonProps } from './types';

/**
 * The account button's placeholders and trigger avatar.
 *
 * Every placeholder uses ACCOUNT_LOADING_FILL, so the loading state stays
 * visible on the light and the dark sidebar. Keep it steady: the pulse's
 * 50% opacity falls below 3:1 contrast.
 */

/** Billing row in the open menu while the plan is still loading. */
export function BillingLoadingRow() {
  return (
    <div
      className={cn(INSET_PANEL_ROW_LAYOUT, 'cursor-default')}
      data-testid='billing-loading'
    >
      <span className={INSET_PANEL_ICON_COLUMN}>
        <span className={cn('size-4 rounded', ACCOUNT_LOADING_FILL)} />
      </span>
      <span className={cn('h-3 w-20 rounded', ACCOUNT_LOADING_FILL)} />
    </div>
  );
}

export interface UserButtonLoadingPlaceholderProps {
  /** The sidebar row with a name, or the bare avatar button. */
  readonly showUserInfo: boolean;
  /** The compact 32px sidebar row. */
  readonly calm: boolean;
  readonly footer?: boolean;
}

/** Stands in for the account button until the session has loaded. */
export function UserButtonLoadingPlaceholder({
  showUserInfo,
  calm,
  footer = false,
}: UserButtonLoadingPlaceholderProps) {
  if (footer) {
    return (
      <div
        className='sidebar-footer-account'
        aria-busy='true'
        data-testid='user-button-loading'
      >
        <span className='sidebar-footer-identity'>
          <BrandLogo
            size='compact'
            className='sidebar-footer-mark'
            aria-hidden
          />
        </span>
      </div>
    );
  }
  if (!showUserInfo) {
    return (
      <div
        data-testid='user-button-loading'
        data-user-button-loading-fill
        className={cn('h-10 w-10 shrink-0 rounded-full', ACCOUNT_LOADING_FILL)}
      />
    );
  }
  return (
    <div
      data-testid='user-button-loading'
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1',
        SHELL_RAIL_ICON_BOX,
        // Founder lock 2026-09-25: single compact 32px row.
        calm && 'h-8'
      )}
    >
      <div
        data-user-button-loading-fill
        className={cn('h-6 w-6 shrink-0 rounded-full', ACCOUNT_LOADING_FILL)}
      />
      <div
        data-user-button-loading-copy
        className={cn('flex-1', SHELL_RAIL_STAGE)}
      >
        <div
          data-user-button-loading-fill
          className={cn('h-3 w-20 rounded-sm', ACCOUNT_LOADING_FILL)}
        />
      </div>
    </div>
  );
}

export interface UserButtonTriggerAvatarProps {
  readonly seed?: string;
  /** The compact row centres the avatar on the nav icon column. */
  readonly calm: boolean;
  readonly src: string | undefined;
  readonly name: string;
  readonly alt: string;
}

/** The avatar in the sidebar account row. */
export function UserButtonTriggerAvatar({
  seed,
  calm,
  src,
  name,
  alt,
}: UserButtonTriggerAvatarProps) {
  const avatar = (
    <Avatar
      seed={seed}
      src={src}
      alt={alt}
      name={name}
      size={calm ? 'sm' : 'xs'}
      className='shrink-0'
    />
  );
  if (!calm) return avatar;
  return (
    <span data-user-button-icon-column className={INSET_PANEL_ICON_COLUMN}>
      {avatar}
    </span>
  );
}

export function getFooterAccountTriggerProps({
  displayName,
  seed,
  userImageUrl,
  footerStatus,
  dockStatus,
}: Readonly<{
  displayName: string;
  readonly seed?: string;
  userImageUrl?: string;
  footerStatus: NonNullable<UserButtonProps['footerStatus']>;
  dockStatus: UserButtonProps['dockStatus'];
}>) {
  return {
    'aria-label': [
      footerStatus.label,
      'Open user menu',
      !footerStatus.mark && getInitials(displayName),
      dockStatus?.label,
    ]
      .filter(Boolean)
      .join(' · '),
    'data-sidebar-footer-trigger': '',
    'data-sidebar-account': '',
    'data-communicating': Boolean(footerStatus.label) || undefined,
    'data-press-scale': footerStatus.mark ? 'none' : undefined,
    'data-sidebar-footer-logo': footerStatus.mark ? '' : undefined,
    className: cn('sidebar-footer-account', SIDEBAR_ENTRY_ROW_CLASS, 'grid'),
    children: (
      <>
        <span
          className={cn(
            SIDEBAR_ENTRY_ICON_SLOT_CLASS,
            'sidebar-footer-mark-slot col-start-1'
          )}
          aria-hidden='true'
        >
          <span
            className='sidebar-footer-mark inline-flex'
            data-seam=''
            aria-hidden='true'
          >
            {footerStatus.mark ?? (
              <Avatar
                seed={seed}
                src={userImageUrl}
                alt=''
                name={displayName}
                size='xs'
              />
            )}
          </span>
        </span>
        {dockStatus?.badges}
      </>
    ),
  };
}

export function getNamedAccountTriggerProps({
  seed,
  userImageUrl,
  displayName,
  userInitials,
  calm,
  dockStatus,
  isMenuOpen,
}: Readonly<{
  readonly seed?: string;
  userImageUrl?: string;
  displayName: string;
  userInitials: string;
  calm: boolean;
  dockStatus: UserButtonProps['dockStatus'];
  isMenuOpen: boolean;
}>) {
  return {
    className: cn(
      'relative group/user-button flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
      SHELL_RAIL_ICON_BOX,
      // name only (no workspace subtitle line). The 44px touch target is
      // an invisible hit container, not the visible row height (DS
      // Foundation V1 touch-target rule) — enlarge before:, not h-8.
      // nav icon column and the name starts on the nav label edge.
      calm &&
        'relative h-8 px-0 gap-2 before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2'
    ),
    children: (
      <>
        {dockStatus ? (
          <span className='sr-only'>Open user menu · {dockStatus.label} </span>
        ) : null}
        {dockStatus?.badges}
        <UserButtonTriggerAvatar
          seed={seed}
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
            'size-3 text-sidebar-item-icon transition duration-subtle motion-reduce:transition-none',
            SHELL_RAIL_STAGE,
            isMenuOpen
              ? '-rotate-90 opacity-100'
              : 'opacity-0 group-hover/user-button:opacity-100 group-focus-visible/user-button:opacity-100'
          )}
          aria-hidden='true'
        />
      </>
    ),
  };
}
