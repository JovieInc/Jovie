import { and, eq, isNull } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { agentBearerAccess } from '@/lib/api/agent-access';
import { defineRoute } from '@/lib/api/route-pipeline';
import { db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  releaseTaskStatusEnum,
  taskAgentStatusEnum,
} from '@/lib/db/schema/enums';
import { creatorAgents, tasks } from '@/lib/db/schema/tasks';
import {
  TaskMutationConflictError,
  TaskMutationValidationError,
} from '@/lib/tasks/errors';
import { updateTaskInTransaction } from '@/lib/tasks/mutations.server';

const patchAgentTaskSchema = z.object({
  status: z.enum(releaseTaskStatusEnum.enumValues).optional(),
  agentStatus: z.enum(taskAgentStatusEnum.enumValues).optional(),
  summary: z.string().trim().max(4000).optional(),
  deliverableUrl: z.string().trim().url().max(1000).optional(),
  note: z.string().trim().max(4000).optional(),
  error: z.string().trim().max(1000).nullable().optional(),
  expectedMutationVersion: z.number().int().positive().optional(),
});

type AgentTaskPatch = z.infer<typeof patchAgentTaskSchema>;

/**
 * Agent progress and handoff endpoint.
 * `PATCH /api/v1/agent-tasks/:taskId`
 */
export const PATCH = defineRoute(
  {
    route: '/api/v1/agent-tasks/[taskId]',
    access: agentBearerAccess(),
    body: {
      schema: patchAgentTaskSchema,
      invalidBody: () => ({ error: 'Invalid agent task update payload' }),
    },
  },
  async (
    { auth: agent, body },
    context: { params: Promise<{ taskId: string }> }
  ) => {
    const { taskId } = await context.params;
    if (!z.uuid().safeParse(taskId).success) {
      return NextResponse.json({ error: 'Invalid taskId' }, { status: 400 });
    }

    const [ownedTask] = await db
      .select({
        id: tasks.id,
        agentOutput: tasks.agentOutput,
        status: tasks.status,
      })
      .from(tasks)
      .where(
        and(
          eq(tasks.id, taskId),
          eq(tasks.creatorProfileId, agent.creatorProfileId),
          eq(tasks.assigneeKind, 'agent'),
          eq(tasks.assigneeAgentId, agent.id),
          isNull(tasks.deletedAt)
        )
      )
      .limit(1);

    if (!ownedTask) {
      return NextResponse.json(
        { error: 'Task not assigned to this agent' },
        { status: 404 }
      );
    }

    const saved = await applyAgentTaskPatch(agent, taskId, ownedTask, body);
    return saved;
  }
);

async function applyAgentTaskPatch(
  agent: { id: string; creatorProfileId: string },
  taskId: string,
  ownedTask: {
    agentOutput: Record<string, unknown> | null;
    status: string;
  },
  payload: AgentTaskPatch
) {
  const nowIso = new Date().toISOString();
  const hasOutputUpdate =
    payload.summary !== undefined ||
    payload.deliverableUrl !== undefined ||
    payload.note !== undefined;
  const nextAgentOutput = hasOutputUpdate
    ? {
        ...(ownedTask.agentOutput ?? {}),
        ...(payload.summary !== undefined ? { summary: payload.summary } : {}),
        ...(payload.deliverableUrl !== undefined
          ? { deliverableUrl: payload.deliverableUrl }
          : {}),
        ...(payload.note !== undefined ? { note: payload.note } : {}),
        updatedByAgentAt: nowIso,
      }
    : undefined;

  const openWork =
    ownedTask.status === 'todo' || ownedTask.status === 'backlog';
  const inferredStatus =
    payload.status ??
    (payload.agentStatus === 'drafting' ||
    payload.agentStatus === 'awaiting_review'
      ? openWork
        ? 'in_progress'
        : undefined
      : undefined);

  try {
    const updated = await runAtomicDbOperation(
      async tx => {
        const saved = await updateTaskInTransaction(
          tx,
          agent.creatorProfileId,
          taskId,
          {
            ...(inferredStatus ? { status: inferredStatus } : {}),
            ...(payload.agentStatus
              ? { agentStatus: payload.agentStatus }
              : {}),
            ...(nextAgentOutput ? { agentOutput: nextAgentOutput } : {}),
            ...(payload.error !== undefined
              ? { agentError: payload.error }
              : payload.agentStatus && payload.agentStatus !== 'failed'
                ? { agentError: null }
                : {}),
            expectedMutationVersion: payload.expectedMutationVersion,
          }
        );
        await tx
          .update(creatorAgents)
          .set({ lastSeenAt: new Date() })
          .where(eq(creatorAgents.id, agent.id));
        return saved;
      },
      { actorId: `agent:${agent.id}`, retry: 'serialization' }
    );

    return NextResponse.json({
      task: {
        id: updated.id,
        taskNumber: updated.taskNumber,
        status: updated.status,
        agentStatus: updated.agentStatus,
        agentOutput: updated.agentOutput,
        agentError: updated.agentError,
        mutationVersion: updated.mutationVersion,
        updatedAt: updated.updatedAt,
      },
    });
  } catch (error) {
    if (error instanceof TaskMutationConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof TaskMutationValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}
