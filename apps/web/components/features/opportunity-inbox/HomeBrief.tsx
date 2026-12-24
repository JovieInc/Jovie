'use client';

import { Button } from '@jovie/ui';
import Link from 'next/link';
import { ReleaseArtworkThumb } from '@/components/atoms/ReleaseArtworkThumb';
import {
  APP_ROUTES,
  buildLibraryWorkRoute,
  buildReleaseTasksRoute,
} from '@/constants/routes';
import type { JovieWorkItem } from '@/lib/activity/jovie-work-feed';
import { formatReleaseDate } from '@/lib/discography/formatting';
import type {
  HomeLeadRelease,
  HomeReleaseLead,
} from '@/lib/home/home-release-types';
import { useDashboardAnalyticsQuery } from '@/lib/queries/useDashboardAnalyticsQuery';
import { useJovieWorkFeedQuery } from '@/lib/queries/useJovieWorkFeedQuery';
import type { DashboardAnalyticsResponse } from '@/types/analytics';
import {
  type HomeSetupProgress,
  listHomeSetupSteps,
} from './OpportunityInboxEmptyState';

const WORK_ROW_LIMIT = 3;
const ARTWORK_SIZE = 120;

export interface HomeBriefProps {
  readonly profileId: string;
  readonly releaseLead: HomeReleaseLead;
  readonly setup?: HomeSetupProgress;
}

/** The one step a release needs: its own open task, then unfinished setup. */
export function selectLeadStep(
  release: HomeLeadRelease,
  setup?: HomeSetupProgress
): { detail: string | null; label: string; href: string } {
  const setupStep = setup
    ? listHomeSetupSteps(setup).find(step => !step.complete)
    : undefined;
  if (setupStep && !release.nextStepTitle) {
    return {
      detail: setupStep.description,
      label: setupStep.label,
      href: setupStep.href,
    };
  }
  return release.upcoming
    ? {
        detail: release.nextStepTitle
          ? `Next step: ${release.nextStepTitle}`
          : null,
        label: 'Open Release Plan',
        href: buildReleaseTasksRoute(release.id),
      }
    : {
        detail: null,
        label: 'Open Release',
        href: buildLibraryWorkRoute(release.id),
      };
}

interface BriefRow {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly href?: string;
}

export function selectActiveWork(
  items: readonly JovieWorkItem[] | undefined
): BriefRow[] {
  return (items ?? [])
    .filter(item => item.phase === 'pending' || item.phase === 'in_progress')
    .slice(0, WORK_ROW_LIMIT)
    .map(item => ({
      id: item.id,
      label: item.title,
      value: item.statusLabel,
      href: item.href,
    }));
}

/** Only numbers we measured. A metric we do not have is left out. */
export function selectWeekRows(
  analytics: DashboardAnalyticsResponse | undefined
): BriefRow[] {
  if (!analytics) return [];
  const format = new Intl.NumberFormat('en-US');
  const candidates: ReadonlyArray<
    readonly [string, string, number | undefined]
  > = [
    ['views', 'Profile views', analytics.profile_views],
    ['listens', 'Listen clicks', analytics.listen_clicks],
    ['fans', 'New fans', analytics.subscribers],
  ];
  const rows = candidates.flatMap(([id, label, value]) =>
    typeof value === 'number' && Number.isFinite(value)
      ? [{ id, label, value: format.format(value), raw: value }]
      : []
  );
  if (!rows.some(row => row.raw > 0)) return [];
  return rows.map(({ id, label, value }) => ({ id, label, value }));
}

function BriefList({
  heading,
  rows,
  testId,
}: Readonly<{ heading: string; rows: readonly BriefRow[]; testId: string }>) {
  if (rows.length === 0) return null;
  const headingId = `home-brief-${testId}-heading`;
  return (
    <section aria-labelledby={headingId} data-testid={`home-brief-${testId}`}>
      <h2
        id={headingId}
        className='mb-1 text-balance text-app font-normal text-tertiary-token'
      >
        {heading}
      </h2>
      <ul>
        {rows.map(row => {
          const content = (
            <>
              <span className='min-w-0 flex-1 truncate text-primary-token'>
                {row.label}
              </span>
              <span className='shrink-0 tabular-nums text-tertiary-token'>
                {row.value}
              </span>
            </>
          );
          return (
            <li key={row.id}>
              {row.href ? (
                <Link
                  href={row.href}
                  className='focus-ring-themed -mx-2 flex min-h-9 items-center max-sm:min-h-11 gap-4 rounded-md px-2 text-app hover:bg-surface-1'
                >
                  {content}
                </Link>
              ) : (
                <div className='flex min-h-9 items-center gap-4 text-app'>
                  {content}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Home's lead (JOV-17956): the release that matters now and the one step it
 * needs, then what Jovie is working on and this week's measured numbers.
 */
export function HomeBrief({ profileId, releaseLead, setup }: HomeBriefProps) {
  const workQuery = useJovieWorkFeedQuery({ profileId, range: '7d' });
  const analyticsQuery = useDashboardAnalyticsQuery({ range: '7d' });
  return (
    <HomeBriefView
      releaseLead={releaseLead}
      setup={setup}
      workItems={workQuery.data}
      analytics={analyticsQuery.data}
    />
  );
}

export interface HomeBriefViewProps {
  readonly releaseLead: HomeReleaseLead;
  readonly setup?: HomeSetupProgress;
  readonly workItems?: readonly JovieWorkItem[];
  readonly analytics?: DashboardAnalyticsResponse;
}

/** Presentational Home lead; every list hides when it has nothing real. */
export function HomeBriefView({
  releaseLead,
  setup,
  workItems,
  analytics,
}: HomeBriefViewProps) {
  const workRows = selectActiveWork(workItems);
  const weekRows = selectWeekRows(analytics);
  const release = releaseLead.release;
  const step = release ? selectLeadStep(release, setup) : null;

  return (
    <div className='space-y-8' data-testid='home-brief'>
      {release && step ? (
        <section
          aria-labelledby='home-brief-release-title'
          className='flex items-center gap-5 max-sm:gap-4'
          data-testid='home-brief-release'
          data-release-state={release.upcoming ? 'upcoming' : 'latest'}
        >
          <ReleaseArtworkThumb
            src={release.artworkUrl}
            alt={release.title}
            size={ARTWORK_SIZE}
            fallbackIconClass='size-8'
          />
          <div className='min-w-0 flex-1 space-y-1'>
            <p className='text-app text-tertiary-token'>
              {release.upcoming ? 'Next out' : 'Latest release'}
              {release.releaseDate
                ? `, ${formatReleaseDate(release.releaseDate)}`
                : ''}
            </p>
            <h1
              id='home-brief-release-title'
              className='truncate text-2xl font-normal text-primary-token max-sm:text-xl'
            >
              {release.title}
            </h1>
            {step.detail ? (
              <p className='line-clamp-2 text-app text-secondary-token'>
                {step.detail}
              </p>
            ) : null}
            <div className='pt-3'>
              <Button asChild variant='primary'>
                <Link href={step.href}>{step.label}</Link>
              </Button>
            </div>
          </div>
        </section>
      ) : releaseLead.availability === 'available' ? (
        <section
          aria-labelledby='home-brief-empty-title'
          className='space-y-3'
          data-testid='home-brief-no-release'
        >
          <p
            id='home-brief-empty-title'
            className='text-app text-secondary-token'
          >
            No releases yet.
          </p>
          <Button asChild variant='primary'>
            <Link href={APP_ROUTES.RELEASES}>Add Your First Release</Link>
          </Button>
        </section>
      ) : null}
      <BriefList heading='Jovie is working on' rows={workRows} testId='work' />
      <BriefList heading='This week' rows={weekRows} testId='week' />
    </div>
  );
}
