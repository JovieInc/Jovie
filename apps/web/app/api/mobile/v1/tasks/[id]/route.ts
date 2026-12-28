import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import { mobileTaskAccess } from '@/lib/mobile/task-access';
import {
  TaskMutationAccessError,
  TaskMutationConflictError,
} from '@/lib/tasks/errors';
import { updateTaskInTransaction } from '@/lib/tasks/mutations.server';
import { OPEN_TASK_STATUS } from '@/lib/tasks/task-board';

export const runtime = 'nodejs';

export const PATCH = defineRoute(
  {
    route: '/api/mobile/v1/tasks/[id]',
    access: mobileTaskAccess,
    body: {
      schema: z.strictObject({
        status: z.enum(['done', OPEN_TASK_STATUS]),
        expectedMutationVersion: z.int().positive(),
      }),
      maxBodySize: 1024,
      redactParseErrors: true,
    },
  },
  async ({ auth, body }, context: { params: Promise<{ id: string }> }) => {
    const { id } = await context.params;
    const missing = () =>
      NextResponse.json({ error: 'Task not found' }, { status: 404 });
    if (!z.uuid().safeParse(id).success) return missing();
    try {
      const { status, completedAt, mutationVersion } =
        await runAtomicDbOperation(
          tx => updateTaskInTransaction(tx, auth.profileId, id, body),
          { actorId: auth.actorId, retry: 'serialization' }
        );
      return NextResponse.json({ id, status, completedAt, mutationVersion });
    } catch (error) {
      if (error instanceof TaskMutationAccessError) return missing();
      if (error instanceof TaskMutationConflictError)
        return NextResponse.json({ error: error.code }, { status: 409 });
      throw error;
    }
  }
);
