'use client';

import { inputVariants, PlainButton } from '@jovie/ui';
import { Search } from 'lucide-react';
import { useEffect } from 'react';
import { Icon } from '@/components/atoms/Icon';
import { useHeaderActions } from '@/contexts/HeaderActionsContext';
import { cn } from '@/lib/utils';
import {
  getSidebarNavIconClassName,
  getSidebarNavRowClassName,
} from './SidebarNavItem';
import {
  SIDEBAR_HEADER_ICON_BUTTON_CLASS,
  SIDEBAR_HEADER_ICON_CLASS,
} from './sidebar-header-icon-button';
import { SIDEBAR_SEARCH_MAGNIFIER_SLOT_CLASS } from './sidebar-optical';
import { Tooltip } from './Tooltip';

/**
 * Sidebar entry for the one shell-owned search/command surface.
 *
 * Its former popover duplicated command search and competed with the main
 * plane. The trigger stays in the rail for fast discovery; the active input
 * is rendered in the breadcrumb seam by the command surface itself.
 */
export function HeaderSearchSurfaceFromContext({
  className,
  calm = false,
  compact = false,
  penRail = false,
  field = false,
}: {
  readonly className?: string;
  readonly calm?: boolean;
  readonly compact?: boolean;
  readonly penRail?: boolean;
  /** The sidebar's first row: a full-width field look (SidebarSearchRow). */
  readonly field?: boolean;
}) {
  const { closeCommandPalette, isCommandPaletteOpen, openCommandPalette } =
    useHeaderActions();

  useEffect(() => {
    if (!isCommandPaletteOpen) return;

    const dismissSearchFromSidebar = (event: MouseEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest('[data-app-shell-sidebar-mount="true"]')
      ) {
        closeCommandPalette();
      }
    };

    document.addEventListener('click', dismissSearchFromSidebar, true);
    return () => {
      document.removeEventListener('click', dismissSearchFromSidebar, true);
    };
  }, [closeCommandPalette, isCommandPaletteOpen]);

  if (field) {
    return (
      <PlainButton
        type='button'
        data-app-search-trigger='true'
        data-sidebar-search-trigger='true'
        aria-label='Search Jovie'
        aria-keyshortcuts='Meta+K'
        aria-expanded={isCommandPaletteOpen}
        onClick={
          isCommandPaletteOpen ? closeCommandPalette : openCommandPalette
        }
        className={cn(
          inputVariants({ inputSize: 'sm' }),
          'sidebar-search-trigger items-center text-left text-tertiary-token',
          className
        )}
      >
        <span
          className={SIDEBAR_SEARCH_MAGNIFIER_SLOT_CLASS}
          aria-hidden='true'
        >
          <Search className='size-3.5 text-sidebar-item-icon' />
        </span>
        <span className='sidebar-search-trigger-label min-w-0 flex-1 truncate'>
          Search
        </span>
        <kbd
          data-shortcut-glyph='⌘K'
          className='sidebar-search-trigger-label system-b-shell-search-trigger-kbd shrink-0 text-2xs text-tertiary-token'
        />
      </PlainButton>
    );
  }

  // WCAG 2.5.3 Label in Name: the accessible name must contain the visible
  // text. The calm rail shows 'Search chats' (#22743), so its programmatic
  // name carries that text; compact and default keep the branded name
  // ('Search' is contained in 'Search Jovie').
  const trigger = (
    <PlainButton
      type='button'
      data-app-search-trigger='true'
      onClick={isCommandPaletteOpen ? closeCommandPalette : openCommandPalette}
      className={cn(
        compact
          ? SIDEBAR_HEADER_ICON_BUTTON_CLASS
          : cn(
              getSidebarNavRowClassName({}),
              'text-left',
              penRail && 'sidebar-pen-entry sidebar-pen-search',
              calm && 'h-9 min-w-0 flex-1 rounded-full text-(length:--text-app)'
            ),
        className
      )}
      aria-label={calm ? 'Search chats in Jovie' : 'Search Jovie'}
      aria-keyshortcuts='Meta+K'
    >
      <Icon
        name='Search'
        className={
          compact ? SIDEBAR_HEADER_ICON_CLASS : getSidebarNavIconClassName({})
        }
        aria-hidden='true'
        strokeWidth={compact ? 2 : 2.25}
      />
      {compact ? null : (
        <>
          <span
            className={cn(
              'min-w-0 flex-1 truncate',
              penRail && 'sidebar-pen-label'
            )}
          >
            {calm ? 'Search chats' : 'Search'}
          </span>
          {/* The shortcut hint glyph renders as CSS-generated content (see
              system-b-shell-search-trigger-kbd), never as a DOM text node:
              axe's visible-text pass for WCAG 2.5.3 Label in Name
              (label-content-name-mismatch) reads DOM text only, and
              aria-hidden does NOT exclude text from that pass (verified
              against axe-core 4.14 in Chromium). The shortcut stays
              programmatic for AT via aria-keyshortcuts on the trigger. */}
          <kbd
            data-shortcut-glyph='⌘K'
            className='system-b-shell-search-trigger-kbd shrink-0 text-2xs text-tertiary-token'
          />
        </>
      )}
    </PlainButton>
  );
  return compact ? (
    <Tooltip label='Search Jovie' side='bottom'>
      {trigger}
    </Tooltip>
  ) : (
    trigger
  );
}
