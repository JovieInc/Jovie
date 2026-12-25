import { TooltipProvider } from '@jovie/ui';
import type { Decorator } from '@storybook/nextjs-vite';
import { useState } from 'react';
import {
  createDashboardQueryClient,
  DashboardStoryProviders,
} from '@/.storybook/dashboard-fixtures';

import { DashboardHeader } from '@/components/features/dashboard/organisms/DashboardHeader';
import { AppShellFrame } from '@/components/organisms/AppShellFrame';
import { SidebarProvider } from '@/components/organisms/sidebar';
import { UnifiedSidebar } from '@/components/organisms/UnifiedSidebar';

import { useRightPanel } from '@/contexts/RightPanelContext';
import { ShellSidebarOverrideProvider } from '@/contexts/ShellSidebarOverrideContext';
import {
  AUDIENCE_OVERVIEW_NOW_MS,
  makeAudienceOverview,
  makeAudiencePerson,
} from '@/features/dashboard/audience/AudienceOverview.fixtures';
import { DashboardAudienceWorkspace } from '@/features/dashboard/organisms/DashboardAudienceWorkspace';
import type { AudienceView } from '@/features/dashboard/organisms/dashboard-audience-table';
import { JovieAuthValuesProvider } from '@/hooks/useJovieAuth';
import { AppFlagProvider } from '@/lib/flags/client';
import { APP_FLAG_DEFAULTS } from '@/lib/flags/contracts';
import { queryKeys } from '@/lib/queries';

export function Workspace({
  people,
  counts,
  baseline,
}: ReturnType<typeof makeAudienceOverview>) {
  const [view, setView] = useState<AudienceView>('identified');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const panel = useRightPanel();
  const [filters, onFiltersChange] = useState<
    import('@/features/dashboard/organisms/dashboard-audience-table/types').AudienceFilters
  >({ segments: [] });
  const total = counts[view];
  const rows = Array.from({ length: Math.min(total, 50) }, (_, i) => {
    const person = people[i] ?? makeAudiencePerson(i);
    const createdAt = new Date(
      AUDIENCE_OVERVIEW_NOW_MS - 100 * 86400000
    ).toISOString();
    const source = [
      'instagram.com',
      'open.spotify.com',
      'instagram.com',
      'tiktok.com',
      'youtube.com',
      'x.com',
      null,
    ][i % 7];
    const row = {
      ...person,
      createdAt,
      visits: [5, 3, 6, 2, 1, 4][i % 6] ?? 1,
      referrerHistory: source
        ? [{ url: 'https://' + source, timestamp: createdAt }]
        : [],
      lastSeenAt: new Date(
        Date.parse(person.lastSeenAt ?? '') - Math.floor(i / 20) * 30 * 86400000
      ).toISOString(),
    };

    if (view === 'anonymous' || (view === 'all' && i >= counts.identified))
      return { ...row, type: 'anonymous' as const, displayName: null };
    return i < counts.contacts ? row : { ...row, type: 'spotify' as const };
  });
  if (direction === 'asc') rows.reverse();
  const overview = makeAudienceOverview(
    total,
    0,
    Math.min(total, counts.identified - baseline)
  );
  return (
    <>
      <DashboardAudienceWorkspace
        profileUrl='https://jov.ie/ivo-demo'
        mode='members'
        overview={{ ...overview, counts }}
        view={view}
        rows={rows}
        total={total}
        sort='lastSeen'
        direction={direction}
        onSortChange={() => setDirection(direction === 'asc' ? 'desc' : 'asc')}
        onViewChange={setView}
        onFiltersChange={onFiltersChange}
        subscriberCount={counts.identified}
        filters={filters}
        analyticsMode='static'
      />
      {panel}
    </>
  );
}

export const withAudienceShell: Decorator = Story => {
  const client = createDashboardQueryClient();
  client.setQueryData(queryKeys.chat.conversations(), []);
  return (
    <AppFlagProvider initialFlags={APP_FLAG_DEFAULTS}>
      <DashboardStoryProviders queryClient={client}>
        <TooltipProvider>
          <SidebarProvider defaultOpen>
            <JovieAuthValuesProvider>
              <ShellSidebarOverrideProvider>
                <div className='h-screen w-screen'>
                  <AppShellFrame
                    sidebar={
                      <UnifiedSidebar section='dashboard' variant='jovie' />
                    }
                    header={
                      <DashboardHeader breadcrumbs={[{ label: 'Audience' }]} />
                    }
                    main={
                      <div className='relative flex min-h-0 min-w-0 flex-1'>
                        <Story />
                      </div>
                    }
                  />
                </div>
              </ShellSidebarOverrideProvider>
            </JovieAuthValuesProvider>
          </SidebarProvider>
        </TooltipProvider>
      </DashboardStoryProviders>
    </AppFlagProvider>
  );
};
