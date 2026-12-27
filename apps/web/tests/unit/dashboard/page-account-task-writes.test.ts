import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PAGE_ACCOUNT_HEADER,
  PageAccountRefusedError,
} from '@/lib/auth/page-account-contract';

const mocks = vi.hoisted(() => ({ headers: new Headers(), touched: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: async () => mocks.headers }));
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  unstable_noStore: vi.fn(),
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: 'account-b' }),
}));
vi.mock('@/app/app/(shell)/dashboard/actions/dashboard-data', () => ({
  getDashboardDataEssential: async () => ({
    selectedProfile: { id: 'artist-b' },
    creatorProfiles: [{ id: 'artist-b', isClaimed: true }],
    needsOnboarding: false,
    dashboardLoadError: null,
  }),
}));
vi.mock('@/lib/entitlements/tasks-gate', () => ({
  requireReleasePlanGenerationAccess: vi.fn(),
  requireTasksWorkspaceAccess: vi.fn(),
}));
vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: async () => ({ canAccessTasksWorkspace: true }),
}));
vi.mock('@/lib/chat/release-writes', () => ({
  mergeOwnedArtworkMetadata: mocks.touched,
}));
vi.mock('@/lib/tasks/task-reservation', () => ({
  getNextTaskPosition: mocks.touched,
  reserveTaskNumber: mocks.touched,
  reserveTaskNumbers: mocks.touched,
}));
vi.mock('@/lib/db', () => ({
  db: new Proxy({}, { get: () => mocks.touched }),
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: mocks.touched,
  runLegacyDbTransaction: mocks.touched,
}));

import * as catalog from '@/app/app/(shell)/dashboard/releases/catalog-task-actions';
import * as release from '@/app/app/(shell)/dashboard/releases/task-actions';
import * as playbook from '@/app/app/(shell)/dashboard/tasks/playbook-actions';
import * as task from '@/app/app/(shell)/dashboard/tasks/task-actions';
import * as artwork from '@/app/app/(shell)/releases/[releaseId]/tasks/artwork-face-review-action';

const ID = '7d3c2f0e-5b1a-4c7d-9e2f-1a2b3c4d5e6f';

const writes: Record<string, () => Promise<unknown>> = {
  createTask: () => task.createTask({ title: 'Task' }),
  updateTask: () => task.updateTask(ID, { title: 'Task' }),
  moveTask: () => task.moveTask({} as Parameters<typeof task.moveTask>[0]),
  deleteTask: () => task.deleteTask(ID),
  bulkUpdateTasks: () => task.bulkUpdateTasks([ID], { status: 'done' }),
  startPlaybook: () =>
    playbook.startPlaybook({
      playbookId: 'youtube-video',
      projectName: 'Studio tour',
      targetDate: '2027-01-15',
    }),
  instantiateReleaseTasks: () => release.instantiateReleaseTasks(ID),
  updateReleaseTask: () => release.updateReleaseTask(ID, { status: 'done' }),
  addReleaseTask: () => release.addReleaseTask(ID, { title: 'Task' }),
  deleteReleaseTask: () => release.deleteReleaseTask(ID),
  instantiateReleaseTasksFromCatalog: () =>
    catalog.instantiateReleaseTasksFromCatalog(ID),
  addCatalogTaskToRelease: () => catalog.addCatalogTaskToRelease(ID, 'slug'),
  saveArtworkFaceReview: () =>
    artwork.saveArtworkFaceReview(ID, {
      artworkUrl: 'https://example.com/a.jpg',
      assessment: { kind: 'no-faces' },
    }),
};

const reads = [
  'getTasks',
  'getTaskBoard',
  'getTask',
  'getTaskStats',
  'getReleaseTasks',
  'getReleaseTaskSummary',
  'getReleaseSelectionExplanation',
  'listReleaseSkillClusters',
  'listReleaseTaskCatalog',
];

describe('task writes from a page opened for another account', () => {
  beforeEach(() => {
    mocks.touched.mockReset();
    mocks.headers = new Headers({
      'next-action': 'action-id',
      [PAGE_ACCOUNT_HEADER]: 'account-a',
    });
  });

  it.each(Object.entries(writes))(
    '%s is refused before anything is saved',
    async (_name, write) => {
      const error = await write().catch(caught => caught);
      expect(error).toBeInstanceOf(PageAccountRefusedError);
      expect(error.reason).toBe('account-changed');
      expect(mocks.touched).not.toHaveBeenCalled();
    }
  );

  it('covers every exported task action', () => {
    const exported = [task, playbook, release, catalog, artwork].flatMap(
      actions => Object.keys(actions)
    );
    expect(exported.sort()).toEqual([...Object.keys(writes), ...reads].sort());
  });
});
