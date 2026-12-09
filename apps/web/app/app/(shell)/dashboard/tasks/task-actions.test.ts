import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCREEN_CERT_APP_SHELL_PROFILE_ID } from '@/lib/screen-cert/app-shell-fixture-gate';
import { TaskMutationConflictError } from '@/lib/tasks/errors';

const mocks = vi.hoisted(() => ({
  tx: { marker: 'trusted-transaction' },
  auth: vi.fn(),
  access: vi.fn(),
  profile: vi.fn(),
  select: vi.fn(),
  atomic: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  move: vi.fn(),
  remove: vi.fn(),
  bulk: vi.fn(),
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: mocks.revalidatePath,
  revalidateTag: mocks.revalidateTag,
  updateTag: mocks.updateTag,
  refresh: mocks.refresh,
}));
vi.mock('@/lib/db', () => ({ db: { select: mocks.select } }));
vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: mocks.auth }));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: mocks.atomic,
}));
vi.mock('@/lib/entitlements/tasks-gate', () => ({
  requireTasksWorkspaceAccess: mocks.access,
}));
vi.mock('../requireProfileId', () => ({ requireProfileId: mocks.profile }));
vi.mock('@/lib/tasks/mutations.server', () => ({
  createTaskInTransaction: mocks.create,
  updateTaskInTransaction: mocks.update,
  moveTaskInTransaction: mocks.move,
  deleteTaskInTransaction: mocks.remove,
  bulkUpdateTasksInTransaction: mocks.bulk,
}));

import {
  bulkUpdateTasks,
  createTask,
  deleteTask,
  getTaskBoard,
  getTaskStats,
  getTasks,
  moveTask,
} from './task-actions';

describe('task mutation server boundary', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ userId: 'user-1' });
    mocks.profile.mockResolvedValue('profile-1');
    mocks.atomic.mockImplementation(
      (operation: (tx: unknown) => Promise<unknown>) => operation(mocks.tx)
    );
  });

  it('deletes through the authenticated atomic scope without re-rendering the route', async () => {
    await expect(deleteTask('task-1', 7)).resolves.toEqual({ success: true });
    expect(mocks.auth).toHaveBeenCalledWith({ session: 'fresh' });
    expect(mocks.atomic).toHaveBeenCalledWith(expect.any(Function), {
      actorId: 'user-1',
      retry: 'serialization',
    });
    expect(mocks.remove).toHaveBeenCalledWith(
      mocks.tx,
      'profile-1',
      'task-1',
      7
    );
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.revalidateTag).not.toHaveBeenCalled();
    expect(mocks.updateTag).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('rejects a missing identity before creating or mutating any task', async () => {
    mocks.auth.mockResolvedValue({ userId: null });
    await expect(
      createTask({ title: 'Record the announcement' })
    ).rejects.toThrow('Authentication required');
    expect(mocks.atomic).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('preserves access denial before opening a transaction', async () => {
    mocks.access.mockRejectedValue(new Error('Tasks unavailable'));
    await expect(deleteTask('task-1')).rejects.toThrow('Tasks unavailable');
    expect(mocks.atomic).not.toHaveBeenCalled();
  });

  it('surfaces a rejected move once instead of reporting success after conflicts', async () => {
    const conflict = new TaskMutationConflictError();
    mocks.move.mockRejectedValue(conflict);
    await expect(
      moveTask({
        taskId: 'task-1',
        toStatus: 'done',
        expectedMutationVersion: 3,
      })
    ).rejects.toBe(conflict);
    expect(mocks.move).toHaveBeenCalledOnce();
    expect(mocks.atomic).toHaveBeenCalledOnce();
  });

  it('returns the committed move snapshots unchanged', async () => {
    const committed = {
      success: true,
      affectedTasks: [{ id: 'task-1', mutationVersion: 4 }],
    };
    mocks.move.mockResolvedValue(committed);
    await expect(
      moveTask({
        taskId: 'task-1',
        toStatus: 'done',
        expectedMutationVersion: 3,
      })
    ).resolves.toBe(committed);
  });

  it('passes bulk per-task revisions to one atomic operation', async () => {
    mocks.bulk.mockResolvedValue([]);
    await expect(
      bulkUpdateTasks(
        ['task-1', 'task-2'],
        { priority: 'high' },
        { 'task-1': 2, 'task-2': 5 }
      )
    ).resolves.toEqual({ success: true, affectedTasks: [] });
    expect(mocks.atomic).toHaveBeenCalledOnce();
    expect(mocks.bulk).toHaveBeenCalledWith(
      mocks.tx,
      'profile-1',
      ['task-1', 'task-2'],
      { priority: 'high' },
      { 'task-1': 2, 'task-2': 5 }
    );
  });
});

describe('Tasks navigation count in the screen fixture', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('CI', 'true');
    vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '1');
    vi.stubEnv('VERCEL_ENV', 'development');
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-06T22:00:00Z'));
    mocks.profile.mockResolvedValue(SCREEN_CERT_APP_SHELL_PROFILE_ID);
    mocks.access.mockRejectedValue(new Error('Tasks unavailable'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('fills the board from the same reserved rows as the list without the DB', async () => {
    const list = await getTasks();
    const board = await getTaskBoard();
    expect(board.columns.map(column => column.status)).toEqual([
      'backlog',
      'todo',
      'in_progress',
      'done',
      'cancelled',
    ]);
    expect(board.totalCount).toBe(8);
    expect(
      board.columns.flatMap(column => column.tasks.map(task => task.id)).sort()
    ).toEqual(list.tasks.map(task => task.id).sort());
    for (const column of board.columns) {
      expect(column.totalCount).toBe(column.tasks.length);
      expect(column.tasks.every(task => task.status === column.status)).toBe(
        true
      );
      expect(column.nextCursor).toBeNull();
    }
    const filtered = await getTaskBoard({
      search: '  mastered AUDIO  ',
      limit: 1,
    });
    expect(filtered.totalCount).toBe(1);
    expect(
      filtered.columns.find(column => column.status === 'done')?.tasks[0]?.id
    ).toBe('screen-cert-task-6');
    expect(mocks.access).not.toHaveBeenCalled();
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it('does not serve synthetic board rows to ordinary profiles or production', async () => {
    mocks.profile.mockResolvedValue('profile-1');
    await expect(getTaskBoard()).rejects.toThrow('Tasks unavailable');
    mocks.profile.mockResolvedValue(SCREEN_CERT_APP_SHELL_PROFILE_ID);
    vi.stubEnv('VERCEL_ENV', 'production');
    await expect(getTaskBoard()).rejects.toThrow('Tasks unavailable');
    expect(mocks.access).toHaveBeenCalledTimes(2);
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it('returns the fixture counts and applies a strict cutoff to active tasks', async () => {
    await expect(
      getTaskStats({ newerThan: '2026-12-02T15:00:00Z' })
    ).resolves.toEqual({
      backlog: 1,
      todo: 3,
      inProgress: 2,
      done: 1,
      cancelled: 1,
      activeTodoCount: 6,
      newActiveTodoCount: 2,
    });
    await expect(
      getTaskStats({ newerThan: '2026-12-02T10:00:00Z' })
    ).resolves.toMatchObject({ newActiveTodoCount: 5 });
    expect(mocks.access).not.toHaveBeenCalled();
  });

  it('leaves the unseen count empty when the cutoff is invalid', async () => {
    await expect(getTaskStats({ newerThan: 'invalid' })).resolves.toMatchObject(
      {
        activeTodoCount: 6,
        newActiveTodoCount: 0,
      }
    );
  });

  it('requires paid access for an ordinary profile in fixture mode', async () => {
    mocks.profile.mockResolvedValue('profile-1');
    await expect(getTaskStats()).rejects.toThrow('Tasks unavailable');
    expect(mocks.access).toHaveBeenCalledOnce();
  });

  it('uses database totals after paid access for an ordinary profile', async () => {
    mocks.profile.mockResolvedValue('profile-1');
    mocks.access.mockResolvedValue(undefined);
    const grouped = [
      { status: 'todo', count: 3 },
      { status: 'in_progress', count: 1 },
      { status: 'done', count: 2 },
    ];
    mocks.select
      .mockReturnValueOnce({
        from: () => ({ where: () => ({ groupBy: async () => grouped }) }),
      })
      .mockReturnValueOnce({
        from: () => ({ where: async () => [{ count: 2 }] }),
      });

    await expect(
      getTaskStats({ newerThan: '2026-12-06T10:00:00Z' })
    ).resolves.toMatchObject({
      activeTodoCount: 4,
      done: 2,
      newActiveTodoCount: 2,
    });
    expect(mocks.access).toHaveBeenCalledOnce();
    expect(mocks.select).toHaveBeenCalledTimes(2);
  });

  it('checks paid access first in production even for the reserved profile', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    await expect(getTaskStats()).rejects.toThrow('Tasks unavailable');
    expect(mocks.access).toHaveBeenCalledOnce();
    expect(mocks.profile).not.toHaveBeenCalled();
  });
});
