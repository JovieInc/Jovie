'use client';

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  PlainButton,
} from '@jovie/ui';
import { Copy, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
} from 'react';
import { Icon } from '@/components/atoms/Icon';
import { toast } from '@/components/feedback';
import { SidebarMenuItem } from '@/components/organisms/sidebar';
import { SHELL_RAIL_LABEL_OVERLAY } from '@/components/shell/rail-motion';
import {
  getSidebarNavIconClassName,
  getSidebarNavRowClassName,
} from '@/components/shell/SidebarNavItem';
import { Tooltip } from '@/components/shell/Tooltip';
import { BASE_URL } from '@/constants/domains';
import { copyToClipboard } from '@/hooks/useClipboard';
import { useIsElectronRuntime } from '@/lib/desktop/electron-bridge';
import type { KeyboardShortcut } from '@/lib/keyboard-shortcuts';
import { navigationInputMethodFromClick } from '@/lib/tracking/navigation-telemetry';
import type { NavigationInputMethod } from '@/lib/tracking/navigation-telemetry-contract';
import { cn } from '@/lib/utils';
import styles from './NavMenuItem.module.css';
import type { NavItem } from './types';

interface NavMenuItemProps {
  readonly calm?: boolean;
  readonly item: NavItem;
  readonly isActive: boolean;
  /** Paint-only acknowledgment while the destination route is resolving. */
  readonly pending?: boolean;
  /**
   * Whether this row paints the selected style. Defaults to
   * `isActive || pending`; the nav owner passes it so a pending destination
   * and the still-current page never both look selected.
   */
  readonly highlighted?: boolean;
  readonly shortcut?: KeyboardShortcut;
  readonly prefetch?: boolean;
  readonly actions?: ReactNode;
  readonly children?: ReactNode;
  readonly onNavigate?: () => void;
  readonly onCancelNavigate?: () => void;
  /** Optional click side effect for links or buttons */
  readonly onClick?: () => void;
  /** Privacy-safe activation callback for a plain same-tab navigation. */
  readonly onActivate?: (inputMethod: NavigationInputMethod) => void;
  /** When true, keeps link markup but prevents navigation on click */
  readonly preventNavigation?: boolean;
  /** When true, renders a button instead of a link */
  readonly renderAsButton?: boolean;
  /** Hover/focus prefetch handler — wired by DashboardNav, not this component */
  readonly onPrefetch?: () => void;
}

interface NavMenuInteractiveElementProps {
  readonly item: NavItem;
  readonly isActive: boolean;
  readonly pending: boolean;
  readonly highlighted: boolean;
  readonly shortcutLabel?: string;
  readonly prefetch?: boolean;
  readonly preventNavigation: boolean;
  readonly renderAsButton: boolean;
  readonly className: string;
  readonly onButtonClick: () => void;
  readonly onLinkClick: (event: MouseEvent<HTMLAnchorElement>) => void;
  readonly onPressStart: () => void;
  readonly onPrefetch?: () => void;
  readonly children: ReactNode;
}

function NavMenuInteractiveElement({
  item,
  isActive,
  pending,
  highlighted,
  shortcutLabel,
  prefetch,
  preventNavigation,
  renderAsButton,
  className,
  onButtonClick,
  onLinkClick,
  onPressStart,
  onPrefetch,
  children,
}: NavMenuInteractiveElementProps) {
  if (renderAsButton) {
    return (
      <PlainButton
        type='button'
        onClick={onButtonClick}
        onPointerDown={onPressStart}
        onMouseEnter={onPrefetch}
        onFocus={onPrefetch}
        aria-pressed={isActive}
        aria-keyshortcuts={shortcutLabel}
        aria-busy={pending || undefined}
        data-navigation-item-id={item.id}
        data-navigation-pending={pending || undefined}
        data-nav-highlighted={highlighted || undefined}
        className={className}
      >
        {children}
      </PlainButton>
    );
  }

  return (
    <Link
      href={item.href}
      prefetch={prefetch}
      onClick={onLinkClick}
      onPointerDown={onPressStart}
      onMouseEnter={onPrefetch}
      onFocus={onPrefetch}
      aria-current={isActive ? 'page' : undefined}
      aria-keyshortcuts={shortcutLabel}
      aria-busy={pending || undefined}
      aria-disabled={preventNavigation || undefined}
      data-navigation-item-id={item.id}
      data-navigation-pending={pending || undefined}
      data-nav-highlighted={highlighted || undefined}
      className={className}
    >
      {children}
    </Link>
  );
}

export function NavMenuItem({
  calm,
  item,
  isActive,
  pending = false,
  highlighted: highlightedProp,
  shortcut,
  prefetch,
  actions,
  children,
  onNavigate,
  onCancelNavigate,
  onClick,
  onActivate,
  preventNavigation = false,
  renderAsButton = false,
  onPrefetch,
}: NavMenuItemProps) {
  const highlighted = highlightedProp ?? (isActive || pending);
  const isElectronRuntime = useIsElectronRuntime();
  const pendingNavigationRef = useRef(false);
  const clearPendingNavigationListenersRef = useRef<(() => void) | null>(null);

  const handleCopyLink = useCallback(async () => {
    const origin =
      globalThis.window === undefined ? BASE_URL : globalThis.location.origin;
    const url = `${origin}${item.href}`;
    const ok = await copyToClipboard(url);
    if (ok) {
      toast.success('Link copied');
    } else {
      toast.error('Failed to copy link');
    }
  }, [item.href]);

  const handleOpenInNewTab = useCallback(() => {
    const origin =
      globalThis.window === undefined ? BASE_URL : globalThis.location.origin;
    globalThis.open(`${origin}${item.href}`, '_blank', 'noopener,noreferrer');
  }, [item.href]);

  const showPendingShell = useCallback(() => {
    if (!onNavigate) {
      return;
    }

    onNavigate();
  }, [onNavigate]);

  const clearPendingNavigationListeners = useCallback(() => {
    clearPendingNavigationListenersRef.current?.();
    clearPendingNavigationListenersRef.current = null;
  }, []);

  const cancelPendingNavigation = useCallback(() => {
    if (!pendingNavigationRef.current) {
      return;
    }

    pendingNavigationRef.current = false;
    clearPendingNavigationListeners();
    onCancelNavigate?.();
  }, [clearPendingNavigationListeners, onCancelNavigate]);

  useEffect(
    () => clearPendingNavigationListeners,
    [clearPendingNavigationListeners]
  );

  const handleButtonClick = useCallback(() => {
    const hadPendingPointerNavigation = pendingNavigationRef.current;
    pendingNavigationRef.current = false;
    clearPendingNavigationListeners();
    if (!hadPendingPointerNavigation) {
      showPendingShell();
    }
    onClick?.();
  }, [clearPendingNavigationListeners, onClick, showPendingShell]);

  const handleLinkClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>) => {
      const hadPendingPointerNavigation = pendingNavigationRef.current;
      pendingNavigationRef.current = false;
      clearPendingNavigationListeners();
      if (preventNavigation) {
        event.preventDefault();
      }
      const isPlainNavigation =
        !preventNavigation &&
        event.button === 0 &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey;

      if (!hadPendingPointerNavigation && isPlainNavigation) {
        showPendingShell();
      }
      if (isPlainNavigation) {
        onActivate?.(navigationInputMethodFromClick(event.detail));
      }
      onClick?.();

      if (!isPlainNavigation && onNavigate) {
        onCancelNavigate?.();
      }
    },
    [
      clearPendingNavigationListeners,
      onCancelNavigate,
      onClick,
      onActivate,
      onNavigate,
      preventNavigation,
      showPendingShell,
    ]
  );

  const handlePressStart = useCallback(() => {
    if (onNavigate && globalThis.window !== undefined) {
      pendingNavigationRef.current = true;
      clearPendingNavigationListeners();

      const handlePointerUp = () => {
        setTimeout(() => {
          if (pendingNavigationRef.current) {
            cancelPendingNavigation();
          }
        }, 0);
      };
      const handlePointerCancel = () => {
        cancelPendingNavigation();
      };

      globalThis.addEventListener('pointerup', handlePointerUp, true);
      globalThis.addEventListener('pointercancel', handlePointerCancel, true);
      globalThis.addEventListener('blur', handlePointerCancel);
      clearPendingNavigationListenersRef.current = () => {
        globalThis.removeEventListener('pointerup', handlePointerUp, true);
        globalThis.removeEventListener(
          'pointercancel',
          handlePointerCancel,
          true
        );
        globalThis.removeEventListener('blur', handlePointerCancel);
      };
    }

    showPendingShell();
    onPrefetch?.();
  }, [
    cancelPendingNavigation,
    clearPendingNavigationListeners,
    onNavigate,
    onPrefetch,
    showPendingShell,
  ]);

  const shortcutLabel =
    shortcut?.firstKey && shortcut.secondKey
      ? `${shortcut.firstKey.toUpperCase()} ${shortcut.secondKey.toUpperCase()}`
      : shortcut?.shortcutKey?.replaceAll('Ctrl', 'Control');
  const shellNavClassName = getSidebarNavRowClassName({
    calm,
    active: highlighted,
    tone: item.tone,
    className:
      'group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:w-10 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0',
  });
  const shellInnerContent = (
    <>
      {item.iconName ? (
        <Icon
          name={item.iconName}
          className={getSidebarNavIconClassName({
            calm,
            active: highlighted,
            tone: item.tone,
          })}
          strokeWidth={2.25}
          aria-hidden='true'
        />
      ) : (
        <item.icon
          className={getSidebarNavIconClassName({
            calm,
            active: highlighted,
            tone: item.tone,
          })}
          strokeWidth={2.25}
          aria-hidden='true'
        />
      )}
      <span
        className={cn(
          'min-w-0 w-full justify-self-stretch truncate overflow-hidden whitespace-nowrap text-left',
          // A terminal fade reads as intentional truncation only on a
          // full-width label track (long destinations fade instead of hard
          // cropping). Compact w-fit create rows (New Chat, primary tone) hug
          // the text in an auto track — the same fade there sheared the
          // trailing glyph with rail space free (JOV-6181).
          item.tone !== 'primary' && item.tone !== 'secondary'
            ? '[-webkit-mask-image:linear-gradient(to_right,black_calc(100%_-_1.5rem),transparent)]'
            : null,
          item.tone !== 'primary' && item.tone !== 'secondary'
            ? '[mask-image:linear-gradient(to_right,black_calc(100%_-_1.5rem),transparent)]'
            : null,
          // Staged rail-motion exit (JOV-4522): absolute positioning lifts the
          // label out of the collapsed single-column grid so it fades/drifts
          // instead of snapping to display:none or wrapping a phantom row.
          SHELL_RAIL_LABEL_OVERLAY
        )}
      >
        {item.name}
      </span>
      {item.badge != null || shortcutLabel ? (
        <span className='grid shrink-0 justify-self-end group-data-[collapsible=icon]:hidden'>
          {item.badge != null ? (
            <span
              className={cn(
                'col-start-1 row-start-1 justify-self-end',
                shortcutLabel &&
                  'transition-opacity duration-(--duration-sidebar-shortcut-reveal) [[data-sidebar-shortcuts=revealed]_&]:opacity-0'
              )}
            >
              {item.badge}
            </span>
          ) : null}
          {shortcutLabel ? (
            <span
              aria-hidden='true'
              data-shortcut-label={shortcutLabel}
              className={cn(
                styles.shortcutLabel,
                'pointer-events-none col-start-1 row-start-1 justify-self-end whitespace-nowrap text-2xs text-tertiary-token opacity-0 transition-opacity duration-(--duration-sidebar-shortcut-reveal) [[data-sidebar-shortcuts=revealed]_&]:opacity-100'
              )}
            />
          ) : null}
        </span>
      ) : null}
    </>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <SidebarMenuItem>
          <Tooltip label={item.name} side='right' block>
            <NavMenuInteractiveElement
              item={item}
              isActive={isActive}
              pending={pending}
              highlighted={highlighted}
              shortcutLabel={shortcutLabel}
              prefetch={prefetch}
              preventNavigation={preventNavigation}
              renderAsButton={renderAsButton}
              className={shellNavClassName}
              onButtonClick={handleButtonClick}
              onLinkClick={handleLinkClick}
              onPressStart={handlePressStart}
              onPrefetch={onPrefetch}
            >
              {shellInnerContent}
            </NavMenuInteractiveElement>
          </Tooltip>
          {actions}
          {children}
        </SidebarMenuItem>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={handleCopyLink}>
          <Copy className='mr-2 h-3.5 w-3.5' />
          Copy link
        </ContextMenuItem>
        {isElectronRuntime ? null : (
          <ContextMenuItem onSelect={handleOpenInNewTab}>
            <ExternalLink className='mr-2 h-3.5 w-3.5' />
            Open in new tab
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
