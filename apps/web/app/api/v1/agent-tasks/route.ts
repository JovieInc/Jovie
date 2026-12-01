import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { agentBearerAccess } from '@/lib/api/agent-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { db } from '@/lib/db';
import { creatorAgents, tasks } from '@/lib/db/schema/tasks';
import { isTaskStatus } from '@/lib/tasks/task-board';

/**
 * Agent poll endpoint.
 * `GET /api/v1/agent-tasks[?status=<task status>][&since=<ISO>]`
 */
export const GET = defineRoute(
  {
    route: '/api/v1/agent-tasks',
    access: agentBearerAccess(),
  },
  async ({ request, auth: agent }) => {
    const url = new URL(request.url);
    const statusParam = url.searchParams.get('status');
    const sinceParam = url.searchParams.get('since');

    const conditions = [
      eq(tasks.creatorProfileId, agent.creatorProfileId),
      eq(tasks.assigneeKind, 'agent'),
      eq(tasks.assigneeAgentId, agent.id),
      isNull(tasks.deletedAt),
      isNull(tasks.archivedAt),
    ];

    if (statusParam) {
      if (!isTaskStatus(statusParam)) {
        return NextResponse.json(
          { error: 'Invalid status filter' },
          { status: 400 }
        );
      }
      conditions.push(eq(tasks.status, statusParam));
    }

    if (sinceParam) {
      const sinceDate = new Date(sinceParam);
      if (Number.isNaN(sinceDate.getTime())) {
        return NextResponse.json(
          { error: 'Invalid since timestamp' },
          { status: 400 }
        );
      }
      conditions.push(gt(tasks.updatedAt, sinceDate));
    }

    const now = new Date();
    const [rows] = await Promise.all([
      db
        .select({
          id: tasks.id,
          taskNumber: tasks.taskNumber,
          title: tasks.title,
          description: tasks.description,
          status: tasks.status,
          priority: tasks.priority,
          agentStatus: tasks.agentStatus,
          agentInput: tasks.agentInput,
          agentOutput: tasks.agentOutput,
          agentError: tasks.agentError,
          dueAt: tasks.dueAt,
          mutationVersion: tasks.mutationVersion,
          updatedAt: tasks.updatedAt,
        })
        .from(tasks)
        .where(and(...conditions))
        .orderBy(asc(tasks.position), asc(tasks.id))
        .limit(100),
      db
        .update(creatorAgents)
        .set({ lastSeenAt: now })
        .where(eq(creatorAgents.id, agent.id)),
    ]);

    return NextResponse.json({
      agent: {
        id: agent.id,
        name: agent.name,
        kind: agent.kind,
        status: agent.status,
      },
      polledAt: now.toISOString(),
      tasks: rows,
    });
  }
);
