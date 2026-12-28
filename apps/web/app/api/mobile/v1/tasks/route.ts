import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { db } from '@/lib/db';
import { readDecidedApprovals } from '@/lib/mobile/decided-approvals.server';
import { mobileTaskAccess } from '@/lib/mobile/task-access';
import { DEFAULT_TASK_WORKSPACE_FILTERS } from '@/lib/tasks/query-defaults';
import { readTaskList } from '@/lib/tasks/readers.server';
import { buildTaskSections } from '@/lib/tasks/task-sections';
import type { TaskFilters, TaskView } from '@/lib/tasks/types';

export const runtime = 'nodejs';

function mobileTask(task: TaskView) {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    priority: task.priority,
    agentStatus: task.agentStatus,
    assigneeKind: task.assigneeKind,
    releaseId: task.releaseId,
    releaseTitle: task.releaseTitle,
    releaseArtworkUrl: task.releaseArtworkUrl,
    dueAt: task.dueAt,
    scheduledFor: task.scheduledFor,
    completedAt: task.completedAt,
    mutationVersion: task.mutationVersion,
  };
}

export const GET = defineRoute(
  { route: '/api/mobile/v1/tasks', access: mobileTaskAccess },
  async ({ auth, request }) => {
    const params = request.nextUrl.searchParams;
    const position = params.get('position');
    const id = params.get('id');
    let filters: TaskFilters = DEFAULT_TASK_WORKSPACE_FILTERS;
    if (position !== null || id !== null) {
      if (
        !id ||
        !z.uuid().safeParse(id).success ||
        !position ||
        !/^-?[0-9]+$/u.test(position) ||
        !z.int32().safeParse(Number(position)).success
      )
        return NextResponse.json({ error: 'Invalid cursor' }, { status: 400 });
      filters = { ...filters, cursor: { id, position: Number(position) } };
    }
    const [page, decidedApprovals] = await Promise.all([
      readTaskList(db, auth.profileId, filters),
      readDecidedApprovals(auth.actorId, auth.profileId),
    ]);
    const { olderReleases, ...groups } = buildTaskSections(page.tasks);
    return NextResponse.json({
      sections: {
        ...Object.fromEntries(
          Object.entries(groups).map(([name, rows]) => [
            name,
            rows.map(mobileTask),
          ])
        ),
        olderReleases: olderReleases.map(group => ({
          ...group,
          tasks: group.tasks.map(mobileTask),
        })),
      },
      nextCursor: page.nextCursor,
      decidedApprovals,
    });
  }
);
