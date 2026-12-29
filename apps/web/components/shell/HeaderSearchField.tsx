'use client';

import { Button } from '@jovie/ui';
import { Icon } from '@/components/atoms/Icon';
import { useHeaderActions } from '@/contexts/HeaderActionsContext';

/**
 * Top-bar search field for screens without the sidebar search row (phones,
 * Settings). It opens the same command palette as ⌘K; on desktop the sidebar's
 * first row is the one search and this copy hides (JOV-16959).
 */
export function HeaderSearchField() {
  const { isCommandPaletteOpen, openCommandPalette } = useHeaderActions();

  return (
    <Button
      variant='outline'
      size='sm'
      type='button'
      data-app-search-trigger='true'
      data-testid='header-search-field'
      hidden={isCommandPaletteOpen}
      onClick={event => {
        event.currentTarget.focus();
        openCommandPalette();
      }}
      aria-label='Search Jovie'
      aria-keyshortcuts='Meta+K'
      className={
        isCommandPaletteOpen
          ? 'hidden'
          : 'hidden w-56 justify-start sm:inline-flex'
      }
    >
      <Icon
        name='Search'
        className='size-3.5 shrink-0'
        aria-hidden='true'
        strokeWidth={2.25}
      />
      <span className='min-w-0 flex-1 truncate'>Search</span>
      {/* Glyph is CSS-generated so the accessible name stays "Search Jovie"
          (WCAG 2.5.3), same technique as the sidebar trigger it replaces. */}
      <kbd
        data-shortcut-glyph='⌘K'
        className='system-b-shell-search-trigger-kbd shrink-0 text-2xs text-tertiary-token'
      />
    </Button>
  );
}
