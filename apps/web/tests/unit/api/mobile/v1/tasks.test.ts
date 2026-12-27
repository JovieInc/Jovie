import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PATCH } from '@/app/api/mobile/v1/tasks/[id]/route';
import { GET } from '@/app/api/mobile/v1/tasks/route';
import {
  TaskMutationAccessError,
  TaskMutationConflictError,
} from '@/lib/tasks/errors';
import { createDemoTask } from '@/lib/tasks/fixtures/task-sections';
import { DEFAULT_TASK_WORKSPACE_FILTERS } from '@/lib/tasks/query-defaults';
import { buildTaskSections } from '@/lib/tasks/task-sections';

const mocks = vi.hoisted(() => ({
  resolve: vi.fn(),
  plan: vi.fn(),
  read: vi.fn(),
  update: vi.fn(),
  decisions: vi.fn(),
  atomic: vi.fn(async work => work('transaction')),
}));
vi.mock('@/lib/mobile/ready-profile-route', () => ({
  resolveMobileReadyProfile: mocks.resolve,
}));
vi.mock('@/lib/entitlements/server', () => ({
  getAppUserEntitlements: mocks.plan,
}));
vi.mock('@/lib/db', () => ({ db: 'connection' }));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: mocks.atomic,
}));
vi.mock('@/lib/tasks/readers.server', () => ({ readTaskList: mocks.read }));
vi.mock('@/lib/tasks/mutations.server', () => ({
  updateTaskInTransaction: mocks.update,
}));
vi.mock('@/lib/mobile/decided-approvals.server', () => ({
  readDecidedApprovals: mocks.decisions,
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

const id = '93f72285-bd84-41e8-bdc8-93aaa50d1521';
const url = 'https://example.test/api/mobile/v1/tasks';
const headers = {
  authorization: 'Bearer demo',
  'content-type': 'application/json',
};
function patch(body: unknown) {
  return PATCH(
    new NextRequest(url + '/' + id, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );
}
const change = { status: 'done', expectedMutationVersion: 2 };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolve.mockResolvedValue({
    ok: true,
    context: { clerkUserId: 'owner', profile: { id: 'artist' } },
  });
  mocks.plan.mockResolvedValue({ canAccessTasksWorkspace: true });
  mocks.decisions.mockResolvedValue([]);
});
describe('artist tasks', () => {
  it.each([0, 1, 8, 60])('returns the web sections for %i tasks', async n => {
    const tasks = Array.from({ length: n }, (_, i) =>
      createDemoTask({
        id: String(i),
        position: n - i,
        title: 'Moonlit Signal '.repeat(30),
        agentInput: { private: true },
      })
    );
    mocks.read.mockResolvedValue({ tasks, nextCursor: null });
    const response = await GET(new NextRequest(url, { headers }));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.read).toHaveBeenCalledWith(
      'connection',
      'artist',
      DEFAULT_TASK_WORKSPACE_FILTERS
    );
    const data = await response.json();
    expect(data.sections.yours.map((row: { id: string }) => row.id)).toEqual(
      buildTaskSections(tasks).yours.map(task => task.id)
    );
    if (n) {
      expect(data.sections.yours[0]).toMatchObject({
        title: tasks[0]?.title,
        mutationVersion: 1,
      });
      expect(data.sections.yours[0]).not.toHaveProperty('agentInput');
    }
  });
  it('includes persisted decisions and folded release rows', async () => {
    const decided = { id: 'item', decision: 'approve' };
    mocks.decisions.mockResolvedValue([decided]);
    mocks.read.mockResolvedValue({
      tasks: [
        createDemoTask({
          id,
          title: 'Night',
          releaseId: 'old',
          releaseTitle: 'Embers',
          releaseDate: new Date('2020-01-01'),
        }),
      ],
      nextCursor: null,
    });
    const data = await (await GET(new NextRequest(url, { headers }))).json();
    expect(mocks.decisions).toHaveBeenCalledWith('owner', 'artist');
    expect(data.decidedApprovals).toEqual([decided]);
    expect(data.sections.olderReleases[0].tasks[0].id).toBe(id);
  });
  it('validates the shared list cursor before querying', async () => {
    expect(
      (await GET(new NextRequest(url + '?position=7', { headers }))).status
    ).toBe(400);
    expect(mocks.read).not.toHaveBeenCalled();
    mocks.read.mockResolvedValue({ tasks: [], nextCursor: null });
    await GET(new NextRequest(url + '?position=7&id=' + id, { headers }));
    expect(mocks.read).toHaveBeenCalledWith('connection', 'artist', {
      ...DEFAULT_TASK_WORKSPACE_FILTERS,
      cursor: { position: 7, id },
    });
  });
  it('requires a bearer session', async () => {
    expect((await GET(new NextRequest(url))).status).toBe(401);
    expect(mocks.plan).not.toHaveBeenCalled();
  });
  it('denies reads and changes without the plan', async () => {
    mocks.plan.mockResolvedValue({ canAccessTasksWorkspace: false });
    for (const response of [
      await GET(new NextRequest(url, { headers })),
      await patch(change),
    ]) {
      expect(response.status).toBe(403);
      expect(await response.text()).not.toMatch(/upgrade|price/i);
    }
    expect(mocks.plan).toHaveBeenCalledWith('owner');
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.decisions).not.toHaveBeenCalled();
    expect(mocks.atomic).not.toHaveBeenCalled();
  });
  it.each(['done', 'todo'])(
    'sets %s with the session and version',
    async status => {
      mocks.update.mockResolvedValue({ id, status, mutationVersion: 3 });
      const body = { ...change, status };
      const response = await patch(body);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id,
        status,
        mutationVersion: 3,
      });
      expect(mocks.atomic).toHaveBeenCalledWith(expect.any(Function), {
        actorId: 'owner',
        retry: 'serialization',
      });
      expect(mocks.update).toHaveBeenCalledWith(
        'transaction',
        'artist',
        id,
        body
      );
    }
  );
  it('rejects stale versions and hides foreign tasks', async () => {
    mocks.update
      .mockRejectedValueOnce(new TaskMutationConflictError())
      .mockRejectedValueOnce(new TaskMutationAccessError());
    expect((await patch(change)).status).toBe(409);
    expect((await patch(change)).status).toBe(404);
  });
  it.each([
    { status: 'done' },
    { ...change, status: 'cancelled' },
    { ...change, profileId: 'other' },
  ])('rejects invalid changes', async body => {
    expect((await patch(body)).status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
