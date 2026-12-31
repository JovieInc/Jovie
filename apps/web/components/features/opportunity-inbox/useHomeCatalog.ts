'use client';

import { useMemo } from 'react';
import { readMeasuredDashboardCount } from '@/lib/analytics/evidence-receipt';
import { CANONICAL_METRICS } from '@/lib/analytics/metrics';
import { WAITING_TASKS } from '@/lib/inbox/waiting';
import { useDashboardAnalyticsQuery, useReleasesQuery } from '@/lib/queries';
import { useTasksQuery } from '@/lib/queries/useTasksQuery';
import type { TaskAgentStatus, TaskView } from '@/lib/tasks/types';
import {
  buildHomeStats,
  formatHomeDue,
  type HomeCatalog,
  type HomeRow,
  hasPlannedRelease,
  selectHomeLeadRelease,
} from './home-catalog';

const HOME_ROW_LIMIT = WAITING_TASKS.limit;

const AGENT_STATUS_LABELS: Partial<Record<TaskAgentStatus, string>> = {
  queued: 'Queued',
  drafting: 'Drafting',
  awaiting_review: 'Ready for You',
};

function waitingTitle(task: TaskView): string {
  if (task.category !== 'chat' && task.metadata?.source !== 'chat_conversation')
    return task.title;

  const action =
    task.agentStatus === 'awaiting_review'
      ? 'Review the response'
      : 'Continue your conversation';
  return task.releaseTitle
    ? `${action} for ${task.releaseTitle} in Tasks`
    : `${action} in Tasks`;
}

function toRows(
  tasks: readonly TaskView[] | undefined,
  now: Date,
  withAgentStatus: boolean
): HomeRow[] {
  if (!tasks) return [];
  return tasks.slice(0, HOME_ROW_LIMIT).map(task => ({
    id: task.id,
    title: withAgentStatus ? task.title : waitingTitle(task),
    detail:
      formatHomeDue(task.dueAt, now) ??
      (withAgentStatus ? AGENT_STATUS_LABELS[task.agentStatus] : undefined),
  }));
}

export type HomeCatalogState =
  | { readonly status: 'loading' }
  | { readonly status: 'none' }
  | { readonly status: 'ready'; readonly catalog: HomeCatalog };

/** Read the artist's own catalog, open tasks and last 30 days for Home.
 * Only the release list decides the case; tasks and numbers that fail or
 * come back empty just leave their group out.
 */
export function useHomeCatalog(profileId: string): HomeCatalogState {
  const releases = useReleasesQuery(profileId);
  const waiting = useTasksQuery(profileId, WAITING_TASKS);
  const jovieDoing = useTasksQuery(profileId, {
    status: 'in_progress',
    assigneeKind: 'jovie',
    limit: HOME_ROW_LIMIT,
  });
  const analytics = useDashboardAnalyticsQuery({
    range: '30d',
    view: 'traffic',
  });

  return useMemo(() => {
    if (releases.isPending) return { status: 'loading' };
    const now = new Date();
    const releaseRows = releases.data ?? [];
    const lead = hasPlannedRelease(releaseRows, now)
      ? null
      : selectHomeLeadRelease(releaseRows, now);
    if (!lead) return { status: 'none' };

    return {
      status: 'ready',
      catalog: {
        lead,
        waiting: toRows(waiting.data?.tasks, now, false),
        jovieDoing: toRows(jovieDoing.data?.tasks, now, true),
        last30Days: buildHomeStats([
          {
            id: 'profile-views',
            label: CANONICAL_METRICS.profile_views.label,
            value: readMeasuredDashboardCount(analytics.data, 'profile_views'),
          },
          {
            id: 'link-clicks',
            label: 'Link Clicks',
            value: readMeasuredDashboardCount(analytics.data, 'total_clicks'),
          },
        ]),
      },
    };
  }, [
    releases.isPending,
    releases.data,
    waiting.data,
    jovieDoing.data,
    analytics.data,
  ]);
}
