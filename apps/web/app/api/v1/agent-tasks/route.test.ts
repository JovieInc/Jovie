import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskMutationConflictError } from '@/lib/tasks/errors';

const { mockSelect, mockUpdate, mockRunAtomicDbOperation, mockUpdateTaskInTx } =
  vi.hoisted(() => ({
    mockSelect: vi.fn(),
    mockUpdate: vi.fn(),
    mockRunAtomicDbOperation: vi.fn(),
    mockUpdateTaskInTx: vi.fn(),
  }));

vi.mock('@/lib/db', () => ({
  db: {
    select: mockSelect,
    update: mockUpdate,
  },
}));

vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: mockRunAtomicDbOperation,
}));

vi.mock('@/lib/tasks/mutations.server', () => ({
  updateTaskInTransaction: mockUpdateTaskInTx,
}));

import { PATCH } from './[taskId]/route';
import { GET } from './route';

const VALID_TOKEN = 'jva_abcdefghijklmnopqrstuvwxyz123456';
const VALID_AGENT = {
  id: '00000000-0000-4000-8000-000000000010',
  creatorProfileId: '00000000-0000-4000-8000-000000000001',
  name: 'Claude Code',
  kind: 'claude_code' as const,
  status: 'connected' as const,
};
const VALID_TASK_ID = '00000000-0000-4000-8000-000000000099';

function mockSelectOnce(result: unknown[]) {
  mockSelect.mockImplementationOnce(() => ({
    from: () => ({
      where: () => ({
        limit: async () => result,
        orderBy: () => ({
          limit: async () => result,
        }),
      }),
    }),
  }));
}

function mockTouchLastSeen() {
  mockUpdate.mockImplementationOnce(() => ({
    set: () => ({
      where: async () => [],
    }),
  }));
}

describe('external agent tasks API (/api/v1/agent-tasks)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects missing or invalid bearer tokens with 401', async () => {
    const res = await GET(
      new NextRequest('https://jov.ie/api/v1/agent-tasks', {
        headers: { authorization: 'Bearer bad_token' },
      })
    );
    expect(res.status).toBe(401);
  });

  it('rejects paused agents with 403', async () => {
    mockSelectOnce([{ ...VALID_AGENT, status: 'paused' }]);
    const res = await GET(
      new NextRequest('https://jov.ie/api/v1/agent-tasks', {
        headers: { authorization: `Bearer ${VALID_TOKEN}` },
      })
    );
    expect(res.status).toBe(403);
  });

  it('lists delegated tasks for a connected agent and rejects invalid filters', async () => {
    mockSelectOnce([VALID_AGENT]);
    const badFilterRes = await GET(
      new NextRequest('https://jov.ie/api/v1/agent-tasks?status=not_a_status', {
        headers: { authorization: `Bearer ${VALID_TOKEN}` },
      })
    );
    expect(badFilterRes.status).toBe(400);

    mockSelectOnce([VALID_AGENT]);
    mockSelectOnce([
      {
        id: VALID_TASK_ID,
        taskNumber: 12,
        title: 'Build tour landing page',
        description: 'Hero + dates',
        status: 'todo',
        priority: 'high',
        agentStatus: 'queued',
        agentInput: null,
        agentOutput: null,
        agentError: null,
        dueAt: null,
        mutationVersion: 2,
        updatedAt: new Date('2026-12-01T12:00:00.000Z'),
      },
    ]);
    mockTouchLastSeen();

    const res = await GET(
      new NextRequest('https://jov.ie/api/v1/agent-tasks?status=todo', {
        headers: { authorization: `Bearer ${VALID_TOKEN}` },
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.agent).toEqual({
      id: VALID_AGENT.id,
      name: 'Claude Code',
      kind: 'claude_code',
      status: 'connected',
    });
    expect(body.tasks).toHaveLength(1);
    expect(body.tasks[0]).toMatchObject({
      id: VALID_TASK_ID,
      title: 'Build tour landing page',
      agentStatus: 'queued',
    });
  });

  it('updates task progress, merges agentOutput, and maps optimistic version conflicts to 409', async () => {
    // 409 conflict case
    mockSelectOnce([VALID_AGENT]);
    mockSelectOnce([
      { id: VALID_TASK_ID, agentOutput: {}, status: 'in_progress' },
    ]);
    mockRunAtomicDbOperation.mockRejectedValueOnce(
      new TaskMutationConflictError('Task was modified concurrently')
    );

    const conflictRes = await PATCH(
      new NextRequest(`https://jov.ie/api/v1/agent-tasks/${VALID_TASK_ID}`, {
        method: 'PATCH',
        headers: {
          authorization: `Bearer ${VALID_TOKEN}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          agentStatus: 'awaiting_review',
          expectedMutationVersion: 3,
        }),
      }),
      { params: Promise.resolve({ taskId: VALID_TASK_ID }) }
    );
    expect(conflictRes.status).toBe(409);

    // 200 success case
    mockSelectOnce([VALID_AGENT]);
    mockSelectOnce([
      {
        id: VALID_TASK_ID,
        agentOutput: { previousNote: 'Started' },
        status: 'todo',
      },
    ]);

    const txUpdate = vi.fn(() => ({
      set: () => ({
        where: async () => [],
      }),
    }));
    mockUpdateTaskInTx.mockResolvedValueOnce({
      id: VALID_TASK_ID,
      taskNumber: 12,
      status: 'in_progress',
      agentStatus: 'awaiting_review',
      agentOutput: {
        previousNote: 'Started',
        summary: 'PR ready with responsive tour table',
        deliverableUrl: 'https://github.com/JovieInc/Jovie/pull/999',
      },
      agentError: null,
      mutationVersion: 5,
      updatedAt: new Date('2026-12-01T12:05:00.000Z'),
    });
    mockRunAtomicDbOperation.mockImplementationOnce(async fn =>
      fn({ update: txUpdate })
    );

    const okRes = await PATCH(
      new NextRequest(`https://jov.ie/api/v1/agent-tasks/${VALID_TASK_ID}`, {
        method: 'PATCH',
        headers: {
          authorization: `Bearer ${VALID_TOKEN}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          agentStatus: 'awaiting_review',
          summary: 'PR ready with responsive tour table',
          deliverableUrl: 'https://github.com/JovieInc/Jovie/pull/999',
          expectedMutationVersion: 4,
        }),
      }),
      { params: Promise.resolve({ taskId: VALID_TASK_ID }) }
    );

    expect(okRes.status).toBe(200);
    expect(mockUpdateTaskInTx).toHaveBeenCalledWith(
      expect.anything(),
      VALID_AGENT.creatorProfileId,
      VALID_TASK_ID,
      expect.objectContaining({
        status: 'in_progress',
        agentStatus: 'awaiting_review',
        expectedMutationVersion: 4,
        agentOutput: expect.objectContaining({
          previousNote: 'Started',
          summary: 'PR ready with responsive tour table',
          deliverableUrl: 'https://github.com/JovieInc/Jovie/pull/999',
        }),
      })
    );
    const okBody = await okRes.json();
    expect(okBody.task).toMatchObject({
      id: VALID_TASK_ID,
      agentStatus: 'awaiting_review',
      mutationVersion: 5,
    });
  });
});
