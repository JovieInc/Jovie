'use client';

import { Button, CompositeField, HostDrawnInput } from '@jovie/ui';
import { LogOut, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { matchesSettingsSearchQuery } from '@/components/features/settings/settings-decision-admission';
import { useSidebar } from '@/components/organisms/sidebar';
import { SHELL_RAIL_LABEL } from '@/components/shell/rail-motion';
import { SIDEBAR_ENTRY_LABEL_INSET_CLASS } from '@/components/shell/sidebar-optical';
import {
  artistSettingsNavigation,
  paymentsNavItem,
  type SettingsNavItem,
  userSettingsNavigation,
} from '@/features/dashboard/dashboard-nav/config';
import { useAuthSafe } from '@/hooks/useJovieAuth';
import { useDoorVisibility } from '@/lib/availability/AvailabilitySnapshotProvider';
import { visibleNavItems } from '@/lib/availability/visibility';
import { useAppFlag } from '@/lib/flags/client';
import { useDashboardProfileQuery } from '@/lib/queries/useDashboardProfileQuery';
import { cn } from '@/lib/utils';
import { SettingsNavGroup } from './SettingsNavGroup';

// Retain the public import while operator navigation uses the eager group only.
export { SettingsNavGroup } from './SettingsNavGroup';

const GROUP_LABEL_CLASS = cn(
  'mb-1.5 block text-xs font-caption tracking-normal text-sidebar-muted',
  SIDEBAR_ENTRY_LABEL_INSET_CLASS,
  SHELL_RAIL_LABEL
);

/** True when a settings destination matches the sidebar search. */
export function matchesSettingsSearch(
  item: SettingsNavItem,
  query: string
): boolean {
  return matchesSettingsSearchQuery(query, [
    item.name,
    item.description,
    item.admission.userJob,
  ]);
}

function useArtistDisplayName(): string | undefined {
  const { selectedProfile } = useDashboardData();
  // Prefer the TanStack Query cache (updated by profile mutations) over
  // the server-rendered context so the sidebar reflects name edits immediately.
  const { data: cachedProfileData } = useDashboardProfileQuery();
  // Cache may hold either the unwrapped DashboardProfile (from optimistic updates)
  // or the { profile: DashboardProfile } envelope (from server refetch).
  const cachedDisplayName =
    cachedProfileData?.displayName ??
    (
      cachedProfileData as unknown as {
        profile?: { displayName?: string | null };
      }
    )?.profile?.displayName;
  // Only fall back to selectedProfile when cache hasn't loaded yet (undefined/null).
  // If cachedDisplayName is empty string, the user intentionally cleared it.
  return cachedDisplayName == null
    ? selectedProfile?.displayName?.trim() || undefined
    : cachedDisplayName.trim() || undefined;
}

export function useSettingsGroups(query = '') {
  const isStripeConnectEnabled = useAppFlag('STRIPE_CONNECT_ENABLED');
  const doorVisibility = useDoorVisibility();
  const artistName = useArtistDisplayName();
  return useMemo(() => {
    const personal = [...userSettingsNavigation];
    if (isStripeConnectEnabled) {
      // Payments sits after Billing & Subscription.
      const billingIndex = personal.findIndex(i => i.id === 'billing');
      personal.splice(billingIndex + 1, 0, paymentsNavItem);
    }
    // The Profile item carries the artist's display name when available.
    const artist = artistName
      ? artistSettingsNavigation.map(item =>
          item.id === 'artist-profile' ? { ...item, name: artistName } : item
        )
      : artistSettingsNavigation;
    return [
      {
        label: 'Personal',
        items: visibleNavItems('settings-user', personal, doorVisibility),
      },
      {
        label: 'Artist',
        items: visibleNavItems('settings-artist', artist, doorVisibility),
      },
    ].map(group => ({
      ...group,
      items: group.items.filter(item => matchesSettingsSearch(item, query)),
    }));
  }, [artistName, doorVisibility, isStripeConnectEnabled, query]);
}

/**
 * Settings rail, Linear style: a search field that filters destinations,
 * then Personal first and the product areas after it, each item an icon and
 * a label with one active item.
 */
export function SettingsNavigation({
  pathname,
  section,
}: {
  pathname: string;
  section: string;
}) {
  const [query, setQuery] = useState('');
  const { signOut } = useAuthSafe();
  const [signingOut, setSigningOut] = useState(false);
  const { state, isMobile } = useSidebar();

  const groups = useSettingsGroups(query);
  const hasResults = groups.some(group => group.items.length > 0);

  return (
    <nav aria-label={`${section} navigation`} className='flex flex-col gap-4'>
      <search className={SIDEBAR_ENTRY_LABEL_INSET_CLASS}>
        <CompositeField
          shape='pill'
          size='sm'
          surface='shell'
          className='min-w-0 w-full'
        >
          <Search
            aria-hidden='true'
            className='h-3.5 w-3.5 shrink-0 text-tertiary-token'
          />
          <HostDrawnInput
            type='search'
            data-app-search-field='true'
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder='Search'
            aria-label='Search Settings'
            className={cn(
              'min-w-0 flex-1 self-stretch appearance-none text-app tracking-tight text-secondary-token placeholder:text-tertiary-token',
              '[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden'
            )}
          />
        </CompositeField>
      </search>
      {groups.map(group =>
        group.items.length > 0 ? (
          <div key={group.label}>
            <span className={GROUP_LABEL_CLASS}>{group.label}</span>
            <SettingsNavGroup items={group.items} pathname={pathname} />
          </div>
        ) : null
      )}
      {hasResults ? null : (
        <p role='status' className={GROUP_LABEL_CLASS}>
          No settings match
        </p>
      )}
      <Button
        type='button'
        variant='ghost'
        size={state === 'closed' && !isMobile ? 'icon-sm' : 'sm'}
        aria-label={signingOut ? 'Signing Out…' : 'Sign Out'}
        className={cn(
          'mt-2',
          state === 'closed' && !isMobile ? 'justify-center' : 'justify-start'
        )}
        disabled={signingOut}
        onClick={() => {
          setSigningOut(true);
          void signOut().finally(() => setSigningOut(false));
        }}
      >
        <LogOut
          aria-hidden='true'
          className='size-(--app-shell-sidebar-icon-size) shrink-0'
        />
        <span className={SHELL_RAIL_LABEL}>
          {signingOut ? 'Signing Out…' : 'Sign Out'}
        </span>
      </Button>
    </nav>
  );
}
