'use client';

import { useMemo } from 'react';
import { readMeasuredDashboardCount } from '@/lib/analytics/evidence-receipt';
import { WAITING_TASKS } from '@/lib/inbox/waiting';
import { useDashboardAnalyticsQuery, useReleasesQuery } from '@/lib/queries';
import { useTasksQuery } from '@/lib/queries/useTasksQuery';
import type { TaskView } from '@/lib/tasks/types';
import {
  buildHomeStats,
  formatHomeDue,
  HOME_ACTIVITY,
  type HomeCatalog,
  type HomeRow,
  nextHomeRelease,
  selectHomeLeadRelease,
} from './home-catalog';

const HOME_ROW_LIMIT = WAITING_TASKS.limit;

function toRows(
  tasks: readonly TaskView[] | undefined,
  now: Date,
  jobs: boolean
): HomeRow[] {
  return (tasks ?? []).slice(0, HOME_ROW_LIMIT).map(task => ({
    id: task.id,
    title: task.title,
    detail: jobs
      ? task.agentStatus === 'queued'
        ? 'Next'
        : 'Now'
      : (formatHomeDue(task.dueAt, now) ??
        (task.createdAt
          ? new Intl.DateTimeFormat(undefined, {
              month: 'short',
              day: 'numeric',
            }).format(new Date(task.createdAt))
          : undefined)),
  }));
}

export type HomeCatalogState =
  | { readonly status: 'loading' }
  | { readonly status: 'none' }
  | { readonly status: 'ready'; readonly catalog: HomeCatalog };

export function useHomeCatalog(profileId: string): HomeCatalogState {
  const releases = useReleasesQuery(profileId);
  const waiting = useTasksQuery(profileId, WAITING_TASKS);
  const jovieDoing = useTasksQuery(profileId, {
    status: 'in_progress',
    assigneeKind: 'jovie',
    limit: HOME_ROW_LIMIT,
  });
  const analytics = useDashboardAnalyticsQuery({
    range: '1d',
    view: 'traffic',
  });

  return useMemo(() => {
    if (
      releases.isPending ||
      waiting.isPending ||
      jovieDoing.isPending ||
      analytics.isPending
    )
      return { status: 'loading' };
    const now = new Date();
    const releaseRows = releases.data ?? [];
    const lead =
      nextHomeRelease(releaseRows, now) ??
      selectHomeLeadRelease(releaseRows, now);
    const catalog = {
      lead,
      waiting: toRows(waiting.data?.tasks, now, false),
      jovieDoing: toRows(jovieDoing.data?.tasks, now, true),
      sinceYesterday: buildHomeStats([
        {
          id: 'subscribers',
          label: HOME_ACTIVITY.subscribers,
          value: readMeasuredDashboardCount(analytics.data, 'subscribers'),
        },
        {
          id: 'link-clicks',
          label: HOME_ACTIVITY.clicks,
          value: readMeasuredDashboardCount(analytics.data, 'total_clicks'),
        },
      ]),
    };
    if (
      !lead &&
      !catalog.waiting.length &&
      !catalog.jovieDoing.length &&
      !catalog.sinceYesterday.length
    )
      return { status: 'none' };
    return { status: 'ready', catalog };
  }, [
    waiting.isPending,
    jovieDoing.isPending,
    analytics.isPending,
    releases.isPending,
    releases.data,
    waiting.data,
    jovieDoing.data,
    analytics.data,
  ]);
}
