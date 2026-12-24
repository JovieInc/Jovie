import { LineChart } from '@jovie/ui/charts/line-chart';
import Link from 'next/link';
import { Avatar } from '@/components/molecules/Avatar';
import { EmptyState } from '@/components/molecules/EmptyState';
import { PageToolbar } from '@/components/organisms/table';
import { RelativeTimeCell } from '@/components/organisms/table/cells';
import { APP_ROUTES } from '@/constants/routes';
import { AudienceWorkspaceSwitch } from '@/features/dashboard/molecules/AudienceWorkspaceSwitch';
import {
  AUDIENCE_GROWTH_DAYS,
  type AudienceOverviewSummary,
  audiencePeopleNoun,
  describeAnonymousVisitors,
  describeAudienceGrowth,
  describeAudienceLastAction,
  formatAudienceCount,
  getAudiencePersonName,
  getAudiencePersonPlace,
} from '@/lib/audience/overview';
import type { AudienceMember } from '@/types';

/** Below this many new people in the window, a chart only draws one step. */
const MIN_CHART_GAIN = 2;

export interface AudienceOverviewProps extends AudienceOverviewSummary {
  /** Most recently active named people, newest first. */
  readonly people: readonly AudienceMember[];
  /** Current time in ms, fixed by the caller so server and client agree. */
  readonly nowMs: number;
  /** The full audience list, anonymous visitors included. */
  readonly fullListHref?: string;
}

function AudiencePersonRow({
  member,
  nowMs,
}: Readonly<{ member: AudienceMember; nowMs: number }>) {
  const name = getAudiencePersonName(member);
  const place = getAudiencePersonPlace(member);
  const action = describeAudienceLastAction(member.latestActions[0]);
  return (
    <li
      className='flex items-center gap-3 border-b border-subtle py-2.5 last:border-b-0 md:grid md:grid-cols-12'
      data-testid='audience-overview-person'
    >
      <div className='flex min-w-0 flex-1 items-center gap-2.5 md:col-span-4'>
        <Avatar name={name} alt='' size='sm' />
        <div className='min-w-0'>
          <p className='truncate text-app font-medium text-primary-token'>
            {name}
          </p>
          {action ? (
            <p className='truncate text-app text-tertiary-token md:hidden'>
              {action}
            </p>
          ) : null}
        </div>
      </div>
      <p className='hidden truncate text-app text-secondary-token md:col-span-3 md:block'>
        {place ?? ''}
      </p>
      <p className='hidden truncate text-app text-secondary-token md:col-span-4 md:block'>
        {action ?? ''}
      </p>
      <RelativeTimeCell
        value={member.lastSeenAt}
        nowMs={nowMs}
        className='shrink-0 text-right md:col-span-1'
      />
    </li>
  );
}

/**
 * Audience overview: one number, one sentence, the shared growth chart, the
 * people who have left a name, then one quiet line for everyone else.
 */
export function AudienceOverview({
  peopleCount,
  recentPeopleCount,
  anonymousCount,
  growth,
  people,
  nowMs,
  fullListHref = APP_ROUTES.CONTACTS_AUDIENCE_LIST,
}: Readonly<AudienceOverviewProps>) {
  const hasPeople = peopleCount > 0;
  const startCount = growth[0] ?? 0;
  const gained = growth.map(value => value - startCount);
  const showChart = (gained.at(-1) ?? 0) >= MIN_CHART_GAIN;
  const chartLabel = `Named people over the last ${AUDIENCE_GROWTH_DAYS} days, from ${formatAudienceCount(startCount)} to ${formatAudienceCount(peopleCount)}`;

  return (
    <div
      className='flex h-full min-h-0 flex-col'
      data-testid='audience-overview'
    >
      <PageToolbar start={<AudienceWorkspaceSwitch value='audience' />} />
      <div className='min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-6'>
        {hasPeople ? (
          <>
            <section aria-labelledby='audience-overview-count'>
              <p
                id='audience-overview-count'
                className='flex items-baseline gap-2 text-primary-token'
              >
                <span className='text-3xl font-semibold tabular-nums tracking-tight'>
                  {formatAudienceCount(peopleCount)}
                </span>
                <span className='text-app tabular-nums text-tertiary-token'>
                  {audiencePeopleNoun(peopleCount)}
                </span>
              </p>
              <p className='mt-1 text-app tabular-nums text-secondary-token'>
                {describeAudienceGrowth(recentPeopleCount)}
              </p>
              {showChart ? (
                <div className='mt-5 h-28 md:h-40'>
                  <LineChart
                    series={[
                      { id: 'people', values: gained, metric: 'followers' },
                    ]}
                    form='area'
                    label={chartLabel}
                    testId='audience-overview-growth'
                  />
                </div>
              ) : null}
            </section>
            <ul className='mt-6' aria-label='People'>
              {people.map(member => (
                <AudiencePersonRow
                  key={member.id}
                  member={member}
                  nowMs={nowMs}
                />
              ))}
            </ul>
          </>
        ) : (
          <EmptyState
            heading="Get Your First Fan's Name"
            description='Share your profile. When someone signs up for updates, they show up here by name.'
            action={{
              label: 'Share Your Profile',
              href: APP_ROUTES.CHAT_PROFILE_PANEL,
            }}
            presentation='workspace'
            testId='audience-overview-empty'
          />
        )}
        {anonymousCount > 0 ? (
          <p className='mt-4'>
            <Link
              href={fullListHref}
              className='text-app text-tertiary-token transition-colors duration-subtle hover:text-secondary-token'
              data-testid='audience-overview-anonymous'
            >
              {describeAnonymousVisitors(anonymousCount)}
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}
