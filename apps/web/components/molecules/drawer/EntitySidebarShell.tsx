'use client';

// @coverage-via apps/web/tests/unit/components/molecules/EntitySidebarShell.test.tsx

import type { CommonDropdownItem } from '@jovie/ui';
import type { ReactNode } from 'react';
import { RightDrawer } from '@/components/molecules/drawer/RightDrawer';
import { DrawerHeaderActions } from '@/components/molecules/drawer-header/DrawerHeaderActions';
import { SIDEBAR_WIDTH } from '@/lib/constants/layout';
import { cn } from '@/lib/utils';
import { DrawerInlineNote } from './DrawerInlineNote';
import { DrawerSurfaceCard } from './DrawerSurfaceCard';
import { EntityHeader } from './EntityHeader';

export interface EntitySidebarShellProps {
  /** Whether the sidebar drawer is open */
  readonly isOpen: boolean;
  /** Stable target for the controlling rail affordance. */
  readonly id?: string;
  /** Drawer width — defaults to SIDEBAR_WIDTH */
  readonly width?: number;
  /** Accessible label for the drawer landmark */
  readonly ariaLabel: string;
  /** Keyboard handler forwarded to RightDrawer */
  readonly onKeyDown?: (event: KeyboardEvent) => void;
  /** Context menu items for right-click */
  readonly contextMenuItems?: CommonDropdownItem[];
  /** Test ID for the drawer */
  readonly 'data-testid'?: string;
  /** Optional surface override applied to the outer RightDrawer. */
  readonly drawerClassName?: string;
  /** Desktop placement request forwarded to RightDrawer. */
  readonly presentation?: 'push' | 'overlay';

  /** Header title — string or ReactNode */
  readonly title?: ReactNode;
  /** Close handler — renders close button in header */
  readonly onClose?: () => void;
  /** Action buttons rendered in the header (before close button) */
  readonly headerActions?: ReactNode;
  /** Minimal mode keeps top chrome utility-only with the entity header pinned below. */
  readonly headerMode?: 'standard' | 'minimal';
  /** Hide the utility bar in minimal mode; callers retain dismissal ownership. */
  readonly hideMinimalHeaderBar?: boolean;
  /** Add mobile dismissal when a hidden minimal utility bar has no caller-owned Close. */
  readonly showMobileDismissal?: boolean;
  /**
   * Drops the shell's padding so children can paint full-bleed to
   * the drawer edges (e.g. the profile preview gradient hero). Callers own
   * their content insets when enabled.
   */
  readonly contentBleed?: boolean;
  /** Desktop catalog panels have a 16px minimum text and icon inset (JOV-17993). */
  readonly desktopInset?: 'standard' | 'catalog';
  /**
   * Controls whether the rail workspace contains card surfaces or stays one
   * uninterrupted flat surface. The outer RightDrawer remains the surface owner.
   */
  readonly workspaceSurface?: 'flat' | 'raised';

  /**
   * Persistent pre-tab region — pinned above tabs in standard mode and above the
   * scrollable region in minimal mode. Can accept a fragment with multiple
   * elements (e.g., entity card + analytics) — they stack with space-y-2.
   */
  readonly entityHeader?: ReactNode;
  /**
   * Controls whether the minimal-mode entity header is wrapped in a card surface.
   * Defaults to `flat` so the outer RightDrawer owns the inspector surface.
   * A separate card surface requires an explicit opt-in.
   * Only applies when `headerMode='minimal'`.
   */
  readonly entityHeaderSurface?: 'card' | 'flat';
  /** When true, header actions render inside the entity header card instead of the title bar */
  readonly actionsInEntityHeader?: boolean;
  /** Tabs slot — SegmentControl rendered below entity header in standard mode */
  readonly tabs?: ReactNode;
  /** Controls where tabs render when headerMode is minimal. */
  readonly minimalTabsPlacement?: 'card' | 'header';
  /** Optional className override for the tabs wrapper */
  readonly tabsContainerClassName?: string;

  /** Main scrollable content */
  readonly children: ReactNode;
  /** Controls whether scroll is owned by the shell body or a child region. */
  readonly scrollStrategy?: 'child' | 'shell';

  /** Footer slot — pinned to bottom of drawer */
  readonly footer?: ReactNode;
  /** Controls whether the footer renders inside a card surface or stays flat. */
  readonly footerSurface?: 'card' | 'flat';

  /** When true, shows empty state instead of entityHeader + tabs + children */
  readonly isEmpty?: boolean;
  /** Message shown in empty state */
  readonly emptyMessage?: string;
}

/**
 * Unified shell for entity detail sidebars.
 *
 * Provides a consistent layout across Release, Contact, Audience,
 * Profile, and other detail sidebars with standardized spacing
 * and scroll behavior.
 *
 * Standard layout rule: persistent content → tabs → tab content.
 * In minimal mode, the entity header stays pinned above the scrollable region,
 * while callers compose tab controls into the main content.
 * Child-owned scroll is the default so tabbed cards can own their own scroll
 * region. Use shell scroll only for stacked inspector content.
 *
 *  ┌─────────────────────────┐
 *  │ EntityHeader chrome bar │  shrink-0
 *  │ (title + actions +      │
 *  │ close)                  │
 *  ├─────────────────────────┤
 *  │ Entity header (image +  │  shrink-0  (optional, pinned)
 *  ├─────────────────────────┤
 *  │ Scrollable content      │  flex-1 overflow
 *  │                         │
 *  ├─────────────────────────┤
 *  │ Footer                  │  shrink-0  (optional)
 *  └─────────────────────────┘
 */
export function EntitySidebarShell({
  isOpen,
  id,
  width = SIDEBAR_WIDTH,
  ariaLabel,
  onKeyDown,
  contextMenuItems,
  'data-testid': testId,
  drawerClassName,
  presentation,
  title,
  onClose,
  headerActions,
  headerMode = 'standard',
  hideMinimalHeaderBar = false,
  showMobileDismissal = false,
  contentBleed = false,
  desktopInset = 'standard',
  workspaceSurface = 'flat',
  entityHeader,
  entityHeaderSurface = 'flat',
  actionsInEntityHeader = false,
  tabs,
  minimalTabsPlacement = 'card',
  tabsContainerClassName,
  children,
  scrollStrategy = 'child',
  footer,
  footerSurface = 'flat',
  isEmpty = false,
  emptyMessage = 'Select an item to view details.',
}: EntitySidebarShellProps) {
  const isMinimalHeader = headerMode === 'minimal';
  const showMinimalHeaderBar = !(isMinimalHeader && hideMinimalHeaderBar);
  const renderMinimalTabsInHeader =
    isMinimalHeader && minimalTabsPlacement === 'header';
  const hasTopRailContent =
    (showMinimalHeaderBar &&
      Boolean(title || headerActions || entityHeader || tabs)) ||
    (!isMinimalHeader && Boolean(entityHeader || tabs)) ||
    (renderMinimalTabsInHeader && Boolean(tabs));
  const resolvedHeaderTitle = isMinimalHeader
    ? (title ?? <span className='sr-only'>{ariaLabel}</span>)
    : title;
  const closeAction = onClose ? (
    <DrawerHeaderActions
      primaryActions={[]}
      overflowActions={[]}
      onClose={onClose}
    />
  ) : undefined;
  const titleBarActions = actionsInEntityHeader
    ? closeAction
    : (headerActions ?? closeAction);
  // Escape dismiss belongs to onClose even when hideMinimalHeaderBar
  // suppresses chrome Close. Entity-header More actions menus own only
  // their open layer; a closed menu must still dismiss the rail.
  const drawerOnKeyDown =
    onKeyDown ??
    (onClose
      ? (event: KeyboardEvent) => {
          if (event.key === 'Escape') {
            onClose();
          }
        }
      : undefined);
  let minimalEntityHeaderContent: ReactNode = null;
  if (isMinimalHeader && !isEmpty && entityHeader) {
    minimalEntityHeaderContent =
      entityHeaderSurface === 'card' ? (
        <DrawerSurfaceCard
          testId='entity-sidebar-entity-header'
          variant='card'
          className='overflow-hidden lg:mx-0 lg:mt-0'
        >
          {entityHeader}
        </DrawerSurfaceCard>
      ) : (
        <div
          data-testid='entity-sidebar-entity-header'
          data-surface-variant='flat'
          className='lg:mx-0 lg:mt-0'
        >
          {entityHeader}
        </div>
      );
  }
  let footerNode: ReactNode = null;
  if (footer) {
    footerNode =
      footerSurface === 'card' ? (
        <DrawerSurfaceCard
          variant='card'
          className='shrink-0 max-lg:mb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:mx-0'
        >
          <div className='py-2.5'>{footer}</div>
        </DrawerSurfaceCard>
      ) : (
        <div className='shrink-0 py-2.5 max-lg:mb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:mx-0'>
          {footer}
        </div>
      );
  }
  const shellScrollClassName =
    'flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain lg:pt-0';
  const childScrollClassName = 'flex flex-1 min-h-0 flex-col lg:pt-0';
  // Keep the scrollbar and full-width row backgrounds at the drawer edge.
  // The matching padding restores the workspace inset inside the scrollport.
  const bodyClassName =
    scrollStrategy === 'shell'
      ? cn(
          shellScrollClassName,
          !contentBleed &&
            (desktopInset === 'catalog'
              ? 'max-lg:-mx-3 max-lg:px-3 lg:-mx-4 lg:px-4'
              : '-mx-3 px-3')
        )
      : childScrollClassName;
  const bodyChildrenClassName =
    scrollStrategy === 'shell'
      ? 'space-y-2.5'
      : 'flex min-h-0 flex-1 flex-col space-y-2.5';
  const workspaceContentSurface = workspaceSurface === 'flat' ? 'flat' : 'card';
  return (
    <RightDrawer
      id={id}
      isOpen={isOpen}
      width={width}
      ariaLabel={ariaLabel}
      onKeyDown={drawerOnKeyDown}
      contextMenuItems={contextMenuItems}
      data-testid={testId}
      className={drawerClassName}
      presentation={presentation}
    >
      <div
        data-right-rail-workspace
        data-surface-variant={workspaceSurface}
        className={cn(
          'flex h-full min-h-0 flex-col gap-1.5',
          workspaceSurface === 'raised' &&
            // RightDrawer owns the inspector elevation. Keep the workspace
            // transparent so every entity rail shares one uninterrupted plane
            // instead of nesting a same-level card inside it.
            'overflow-hidden bg-transparent shadow-none',
          !contentBleed && 'px-3 py-1.5 lg:py-0',
          !contentBleed && desktopInset === 'catalog' && 'lg:px-4'
        )}
      >
        {isMinimalHeader &&
        hideMinimalHeaderBar &&
        showMobileDismissal &&
        onClose ? (
          <EntityHeader
            layout='chrome'
            title={<span className='sr-only'>{ariaLabel}</span>}
            actions={closeAction}
            className='min-h-9 shrink-0 px-3 py-1 lg:hidden'
          />
        ) : null}
        {hasTopRailContent || minimalEntityHeaderContent ? (
          <div className='shrink-0 space-y-2.5'>
            {hasTopRailContent ? (
              <DrawerSurfaceCard
                variant={workspaceContentSurface}
                className='overflow-hidden'
              >
                {/* Keep the 1px seam geometry without adding a border
                    between the title bar and its surrounding surface. */}
                <div
                  data-entity-sidebar-header-band=''
                  className='bg-transparent pb-px backdrop-blur-[12px]'
                >
                  {showMinimalHeaderBar ? (
                    <EntityHeader
                      layout='chrome'
                      title={resolvedHeaderTitle}
                      actions={titleBarActions}
                      className={cn(
                        'min-h-(--app-shell-header-height)',
                        'px-0'
                      )}
                    />
                  ) : null}

                  {!isMinimalHeader && entityHeader ? (
                    <div className='overflow-visible py-3'>
                      {actionsInEntityHeader && headerActions ? (
                        <div className='mb-2 flex items-center justify-end gap-1'>
                          {headerActions}
                        </div>
                      ) : null}
                      {entityHeader}
                    </div>
                  ) : null}

                  {!isMinimalHeader && tabs ? (
                    <div
                      className={cn(
                        // Preserve the 1px geometry without another visible seam.
                        'overflow-visible border-t border-transparent py-2.5 [&>*]:w-full',
                        tabsContainerClassName
                      )}
                    >
                      {tabs}
                    </div>
                  ) : null}

                  {renderMinimalTabsInHeader && tabs ? (
                    <div
                      className={cn(
                        showMinimalHeaderBar && 'border-t border-transparent',
                        'overflow-visible py-2.5 [&>*]:w-full',
                        tabsContainerClassName
                      )}
                    >
                      {tabs}
                    </div>
                  ) : null}
                </div>
              </DrawerSurfaceCard>
            ) : null}

            <div data-right-rail-section='identity'>
              {minimalEntityHeaderContent}
            </div>
          </div>
        ) : null}

        {isEmpty ? (
          <div className={bodyClassName} data-scroll-strategy={scrollStrategy}>
            <DrawerSurfaceCard variant={workspaceContentSurface}>
              <div className='py-4'>
                <DrawerInlineNote inset='flush' message={emptyMessage} />
              </div>
            </DrawerSurfaceCard>
          </div>
        ) : (
          <>
            <div
              className={bodyClassName}
              data-scroll-strategy={scrollStrategy}
            >
              <div
                className={bodyChildrenClassName}
                data-right-rail-section-stack
              >
                {children}
              </div>
            </div>

            {footerNode}
          </>
        )}
      </div>
    </RightDrawer>
  );
}
