'use client';

import { PlainButton } from '@jovie/ui';
import { ListMusic } from 'lucide-react';
import { type KeyboardEvent, useCallback } from 'react';
import { PROFILE_DRAWER_MENU_ITEM_CLASS } from '../profile-drawer-classes';
import { PROFILE_VIEW_REGISTRY, type ProfileViewKey } from './registry';

const ICON_CLASS = 'size-4 text-quaternary-token';
const MENU_ENTRIES = [
  {
    key: 'share',
    isVisible: () => true,
  },
  {
    key: 'pay',
    isVisible: ({ hasTip }: MenuViewVisibility) => hasTip,
  },
  {
    key: 'contact',
    isVisible: ({ hasContacts }: MenuViewVisibility) => hasContacts,
  },
] as const satisfies readonly {
  readonly key: ProfileViewKey;
  readonly isVisible: (visibility: MenuViewVisibility) => boolean;
}[];

interface MenuViewVisibility {
  readonly hasReleases: boolean;
  readonly hasTourDates: boolean;
  readonly hasTip: boolean;
  readonly hasContacts: boolean;
}

export interface MenuViewProps {
  readonly onNavigate: (view: ProfileViewKey) => void;
  readonly hasReleases: boolean;
  readonly hasTourDates: boolean;
  readonly hasTip: boolean;
  readonly hasContacts: boolean;
  /** Opens the release credits sheet; the entry shows only when provided. */
  readonly onOpenReleaseCredits?: () => void;
}

/**
 * Body of the `menu` view: the navigation rail the user lands on when they
 * tap the profile's overflow menu.
 *
 * Pure view component — no title or shell. Entries are data-dependent; the
 * caller passes in visibility flags. Bottom-tab destinations stay out of this
 * overflow menu so navigation copy does not repeat across surfaces.
 */
export function MenuView({
  onNavigate,
  hasReleases,
  hasTourDates,
  hasTip,
  hasContacts,
  onOpenReleaseCredits,
}: MenuViewProps) {
  const visibility = {
    hasReleases,
    hasTourDates,
    hasTip,
    hasContacts,
  };
  const visibleEntries = MENU_ENTRIES.filter(entry =>
    entry.isVisible(visibility)
  ).map(entry => PROFILE_VIEW_REGISTRY[entry.key]);

  const handleMenuKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const items = Array.from(
        event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')
      );
      if (items.length === 0) return;

      const currentIndex = items.indexOf(document.activeElement as HTMLElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        const nextIndex =
          currentIndex >= 0 ? (currentIndex + 1) % items.length : 0;
        items[nextIndex]?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const prevIndex =
          currentIndex > 0 ? currentIndex - 1 : items.length - 1;
        items[prevIndex]?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1]?.focus();
      }
    },
    []
  );

  return (
    <div
      className='flex flex-col gap-0.5'
      role='menu'
      onKeyDown={handleMenuKeyDown}
    >
      {visibleEntries.map(entry => {
        const Icon = entry.icon;
        return (
          <PlainButton
            key={entry.key}
            type='button'
            role='menuitem'
            className={PROFILE_DRAWER_MENU_ITEM_CLASS}
            onClick={() => onNavigate(entry.key)}
          >
            <Icon className={ICON_CLASS} />
            {entry.title}
          </PlainButton>
        );
      })}
      {onOpenReleaseCredits ? (
        <PlainButton
          type='button'
          role='menuitem'
          className={PROFILE_DRAWER_MENU_ITEM_CLASS}
          onClick={onOpenReleaseCredits}
        >
          <ListMusic className={ICON_CLASS} />
          Release credits
        </PlainButton>
      ) : null}
    </div>
  );
}
