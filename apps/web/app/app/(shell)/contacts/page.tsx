import type { Metadata } from 'next';
import type { SearchParams } from 'nuqs/server';
import { Suspense } from 'react';
import { AudienceInsightsView } from '@/components/features/dashboard/audience/AudienceInsightsView';
import { AudienceOverview } from '@/components/features/dashboard/audience/AudienceOverview';
import { NavigationDestinationReady } from '@/components/features/dashboard/NavigationDestinationReady';
import { AppShellContentPanel } from '@/components/organisms/AppShellContentPanel';
import { BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { AudienceTableLoadingShell } from '@/features/dashboard/organisms/dashboard-audience-table/AudienceTableLoadingShell';
import type { AudienceSegment } from '@/features/dashboard/organisms/dashboard-audience-table/types';
import { LazyDashboardAudienceClient } from '@/features/dashboard/organisms/LazyDashboardAudienceClient';
import { PageErrorState } from '@/features/feedback/PageErrorState';
import { captureError } from '@/lib/error-tracking';
import { audienceFilters, audienceSearchParams } from '@/lib/nuqs';
import { queryKeys } from '@/lib/queries';
import { HydrateClient } from '@/lib/queries/HydrateClient';
import { getDehydratedState, getQueryClient } from '@/lib/queries/server';
import { withTimeout } from '@/lib/resilience/primitives';
import { throwIfRedirect } from '@/lib/utils/redirect-error';
import {
  trimLeadingSlashes,
  trimTrailingSlashes,
} from '@/lib/utils/string-utils';
import { convertDrizzleCreatorProfileToArtist } from '@/types/db';
import {
  type AppShellRouteContext,
  type AppShellRouteContextResult,
  loadAppShellRouteContext,
  requireAppShellDashboardUserId,
} from '../app-shell-route-context';
import { getAudienceServerData } from '../dashboard/audience/audience-data';
import { getAudienceOverviewData } from '../dashboard/audience/audience-overview-data';
import { loadContactsListForPrefetch } from '../dashboard/contacts/actions';
import { loadUpcomingTourDates } from '../dashboard/tour-dates/actions';
import { ContactsPageClient } from './ContactsPageClient';
import {
  resolveContactsWorkspaceTab,
  shouldShowAudienceFullList,
} from './contacts-workspace';

export {
  resolveContactsWorkspaceTab,
  shouldShowAudienceFullList,
} from './contacts-workspace';

export const runtime = 'nodejs';

export const metadata: Metadata = {
  title: 'Audience',
  description: 'Your audience, contacts, and audience insights',
};

export default async function ContactsPage({
  searchParams = Promise.resolve({}),
}: Readonly<{
  searchParams?: Promise<SearchParams>;
}> = {}) {
  const resolvedSearchParams = await searchParams;
  const activeTab = resolveContactsWorkspaceTab(resolvedSearchParams.tab);
  // Bounded wait (JOV-8791 / resilience.spec.ts): a wedged shell data read
  // pins the whole document on AppShellSkeleton forever — the matrix chromium
  // shard-4 failure showed exactly 23 chars (the skeleton's sr-only status)
  // long past the load window. Past the bound, degrade to visible error UI
  // instead of an endless skeleton.
  let routeContext: AppShellRouteContextResult;
  try {
    routeContext = await withTimeout(
      loadAppShellRouteContext({
        route: APP_ROUTES.CONTACTS,
        dashboardErrorLogMessage: 'Dashboard data load failed on contacts page',
        dashboardErrorMessage:
          'Failed to load contacts. Please refresh the page.',
      }),
      {
        timeoutMs: 10_000,
        context: 'Contacts route context',
      }
    );
  } catch (error) {
    throwIfRedirect(error);
    void captureError('Contacts route context load failed', error, {
      route: APP_ROUTES.CONTACTS,
    });
    return (
      <PageErrorState message='Failed to load contacts. Please refresh the page.' />
    );
  }
  if (!routeContext.ok) {
    return routeContext.error;
  }

  const profile = routeContext.dashboardData.selectedProfile;
  if (!profile) {
    return (
      <PageErrorState message='Unable to load your artist profile. Please refresh the page.' />
    );
  }

  // Prefetch contacts into the shared QueryClient so cold /app/contacts paints
  // hydrated rows instead of a 20-row skeleton→10-row fixture swap (CLS 0.625
  // in contacts-screen-proof; tasks/settings already do this).
  if (activeTab === 'contacts') {
    const queryClient = getQueryClient();
    try {
      await queryClient.prefetchQuery({
        queryKey: queryKeys.contacts.list(profile.id),
        queryFn: () => loadContactsListForPrefetch(profile.id),
      });
    } catch (error) {
      void captureError('Contacts prefetch failed on contacts page', error, {
        route: APP_ROUTES.CONTACTS,
      });
    }
  }

  return (
    <AppShellContentPanel
      frame='none'
      contentPadding='none'
      surfaceMode='table'
      data-testid='contacts-workspace'
    >
      <div className='min-h-0 flex-1'>
        {activeTab === 'insights' ? (
          <AudienceInsightsView />
        ) : activeTab === 'audience' &&
          !shouldShowAudienceFullList(resolvedSearchParams) ? (
          <Suspense fallback={<AudienceTableLoadingShell />}>
            <ContactsAudienceOverviewContent routeContext={routeContext} />
          </Suspense>
        ) : activeTab === 'audience' ? (
          <Suspense fallback={<AudienceTableLoadingShell />}>
            <ContactsAudienceWorkspaceContent
              routeContext={routeContext}
              searchParams={searchParams}
            />
          </Suspense>
        ) : (
          <HydrateClient state={getDehydratedState()}>
            <ContactsPageClient
              profileId={profile.id}
              artistName={profile.displayName?.trim() || profile.username}
              artistHandle={profile.usernameNormalized ?? profile.username}
            />
          </HydrateClient>
        )}
      </div>
    </AppShellContentPanel>
  );
}

async function ContactsAudienceOverviewContent({
  routeContext,
}: Readonly<{ routeContext: AppShellRouteContext }>) {
  try {
    const dashboardUserId = requireAppShellDashboardUserId(
      routeContext,
      APP_ROUTES.CONTACTS
    );
    const profileId = routeContext.dashboardData.selectedProfile?.id;
    if (!profileId) {
      return (
        <PageErrorState message='Unable to load your artist profile. Please refresh the page.' />
      );
    }
    const nowMs = Date.now();
    const overview = await getAudienceOverviewData({
      userId: dashboardUserId,
      profileId,
      nowMs,
    });
    return (
      <>
        <NavigationDestinationReady destination='contacts' />
        <AudienceOverview {...overview} nowMs={nowMs} />
      </>
    );
  } catch (error) {
    throwIfRedirect(error);
    void captureError('Contacts audience overview failed', error, {
      route: APP_ROUTES.CONTACTS,
    });
    return (
      <PageErrorState message='Failed to load audience data. Please refresh the page.' />
    );
  }
}

async function ContactsAudienceWorkspaceContent({
  routeContext,
  searchParams,
}: Readonly<{
  routeContext: AppShellRouteContext;
  searchParams: Promise<SearchParams>;
}>) {
  try {
    const isE2E = process.env.NEXT_PUBLIC_E2E_MODE === '1';
    const { dashboardData } = routeContext;
    const dashboardUserId = requireAppShellDashboardUserId(
      routeContext,
      APP_ROUTES.CONTACTS
    );
    const artist = dashboardData.selectedProfile
      ? convertDrizzleCreatorProfileToArtist(dashboardData.selectedProfile)
      : null;
    const profileUrl =
      artist?.handle && artist.handle.length > 0
        ? `${trimTrailingSlashes(BASE_URL)}/${trimLeadingSlashes(artist.handle)}`
        : undefined;
    const parsedParams = await audienceSearchParams.parse(searchParams);
    const validSegments = parsedParams.segments.filter(
      (segment): segment is AudienceSegment =>
        (audienceFilters as readonly string[]).includes(segment)
    );
    // Bounded wait (JOV-8791 / resilience.spec.ts): a wedged audience read
    // left the whole document parked on AppShellSkeleton forever (matrix run
    // 41165879189, chromium shard 4 — body text never passed the 23-char
    // skeleton status line). Past the bound, throw to the route error
    // boundary so the page shows error UI instead of a permanent skeleton.
    const [audienceData, tourDates] = await withTimeout(
      Promise.all([
        getAudienceServerData({
          userId: dashboardUserId,
          selectedProfileId: artist?.id ?? null,
          searchParams: {
            page: String(parsedParams.page),
            pageSize: String(parsedParams.pageSize),
            sort: parsedParams.sort,
            direction: parsedParams.direction,
          },
          view: parsedParams.view,
          includeDetails: !isE2E,
          segments: validSegments,
        }),
        !isE2E && artist?.id
          ? loadUpcomingTourDates(artist.id).catch(() => [])
          : Promise.resolve([]),
      ]),
      {
        timeoutMs: 10_000,
        context: 'Contacts audience data',
      }
    );

    return (
      <LazyDashboardAudienceClient
        mode={audienceData.mode}
        view={audienceData.view}
        initialRows={audienceData.rows}
        total={audienceData.total}
        page={audienceData.page}
        pageSize={audienceData.pageSize}
        sort={audienceData.sort}
        direction={audienceData.direction}
        profileUrl={profileUrl}
        profileId={artist?.id ?? undefined}
        subscriberCount={audienceData.subscriberCount}
        totalAudienceCount={audienceData.totalAudienceCount}
        filters={{ segments: validSegments }}
        tourDates={tourDates.map(
          (tourDate: { city: string; startDate: string }) => ({
            city: tourDate.city,
            startDate: tourDate.startDate,
          })
        )}
      />
    );
  } catch (error) {
    throwIfRedirect(error);
    void captureError('Contacts audience workspace failed', error, {
      route: APP_ROUTES.CONTACTS,
    });
    return (
      <PageErrorState message='Failed to load audience data. Please refresh the page.' />
    );
  }
}
