'use client';

import { DrawerSection, StatTile } from '@/components/molecules/drawer';
import { CANONICAL_METRICS } from '@/lib/analytics/metrics';
import { getTimeRangeLabel } from '@/lib/analytics/time-range';
import { useDashboardAnalyticsQuery } from '@/lib/queries';
import { cn } from '@/lib/utils';
import type {
  AnalyticsRange,
  DashboardAnalyticsResponse,
} from '@/types/analytics';
import { buildProfileSmartLinkMetrics } from './ProfileSmartLinkAnalytics';

const ACTIVITY_RANGE: AnalyticsRange = '30d';
const ACTIVITY_GRID_CLASSNAME = 'grid grid-cols-2 gap-4';
/** Loading tiles carry the same labels the loaded tiles will show. */
const LOADING_TILES = [
  { id: 'profile-views', label: CANONICAL_METRICS.profile_views.label },
  { id: 'link-clicks', label: 'Link Clicks' },
] as const;

export interface ProfileRailActivityViewProps {
  readonly data: DashboardAnalyticsResponse | null | undefined;
  readonly range?: AnalyticsRange;
  readonly loading: boolean;
  readonly isFetching?: boolean;
  readonly isError?: boolean;
}

function ActivityBody({
  data,
  range,
  loading,
  isError,
}: Readonly<{
  data: ProfileRailActivityViewProps['data'];
  range: AnalyticsRange;
  loading: boolean;
  isError: boolean;
}>) {
  if (loading && !data) {
    return (
      <output
        aria-label='Loading Analytics'
        className={ACTIVITY_GRID_CLASSNAME}
      >
        {LOADING_TILES.map(tile => (
          <StatTile key={tile.id} label={tile.label} state='loading' />
        ))}
      </output>
    );
  }
  if (isError && !data) {
    return (
      <p className='text-xs leading-5 text-secondary-token'>
        Analytics unavailable.
      </p>
    );
  }
  const metrics = data ? buildProfileSmartLinkMetrics(data, range) : [];
  if (metrics.length === 0) {
    return (
      <p className='text-xs leading-5 text-secondary-token'>No visits yet.</p>
    );
  }
  return (
    <div className={ACTIVITY_GRID_CLASSNAME}>
      {metrics.map(metric => (
        <div key={metric.id} data-testid={`profile-rail-activity-${metric.id}`}>
          <StatTile label={metric.label} value={metric.value} />
        </div>
      ))}
    </div>
  );
}

/**
 * Profile views and link clicks on the rail's inset grid, drawn with the
 * canonical StatTile. The window is named once in the section header instead
 * of under each number, and the block holds one height across loading,
 * empty and ready so the rail never jumps.
 */
export function ProfileRailActivityView({
  data,
  range = ACTIVITY_RANGE,
  loading,
  isFetching = false,
  isError = false,
}: ProfileRailActivityViewProps) {
  return (
    <DrawerSection
      title='Activity'
      collapsible={false}
      sectionKind='facts'
      testId='profile-rail-activity'
      actions={
        <span className='text-2xs leading-4 text-tertiary-token'>
          {getTimeRangeLabel(range, 'menu')}
        </span>
      }
    >
      <div
        aria-busy={loading || isFetching ? true : undefined}
        className={cn(
          'flex min-h-10 items-center transition-opacity duration-subtle [&>*]:w-full',
          isFetching && !loading && 'opacity-80'
        )}
      >
        <ActivityBody
          data={data}
          range={range}
          loading={loading}
          isError={isError}
        />
      </div>
    </DrawerSection>
  );
}

/** Reads the same cached 30-day traffic query the share card already uses. */
export function ProfileRailActivity() {
  const { data, isPending, isFetching, isError } = useDashboardAnalyticsQuery({
    range: ACTIVITY_RANGE,
    view: 'traffic',
  });
  return (
    <ProfileRailActivityView
      data={data}
      // isPending, not isLoading: offline with no cache the query is paused.
      loading={isPending}
      isFetching={isFetching}
      isError={isError}
    />
  );
}
