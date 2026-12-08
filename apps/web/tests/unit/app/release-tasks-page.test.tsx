import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockDbSelect,
  mockDbInsert,
  mockDbUpdate,
  mockDbRows,
  mockGetCurrentUserEntitlements,
  mockLoadAppShellRouteContext,
  mockNotFound,
  mockRedirect,
} = vi.hoisted(() => ({
  mockDbSelect: vi.fn(),
  mockDbInsert: vi.fn(),
  mockDbUpdate: vi.fn(),
  mockDbRows: { rows: [] as Array<Record<string, unknown>> },
  mockGetCurrentUserEntitlements: vi.fn(),
  mockLoadAppShellRouteContext: vi.fn(),
  mockNotFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock('next/navigation', () => ({
  notFound: mockNotFound,
  redirect: mockRedirect,
}));

vi.mock('server-only', () => ({}));

vi.mock('@/lib/db', () => ({
  db: {
    select: mockDbSelect,
    insert: mockDbInsert,
    update: mockDbUpdate,
  },
}));

vi.mock('@/lib/entitlements/server', () => ({
  getCurrentUserEntitlements: mockGetCurrentUserEntitlements,
}));

vi.mock('@/app/app/(shell)/app-shell-route-context', () => ({
  loadAppShellRouteContext: mockLoadAppShellRouteContext,
}));

vi.mock(
  '@/app/app/(shell)/releases/[releaseId]/tasks/artwork-face-review-action',
  () => ({ saveArtworkFaceReview: vi.fn() })
);

vi.mock('@/components/features/dashboard/release-tasks', () => ({
  ReleaseTaskPage: ({
    releaseId,
    releaseTitle,
    faceApprovals,
  }: {
    releaseId: string;
    releaseTitle: string;
    faceApprovals?: ReactNode;
  }) => (
    <div data-testid='release-task-page'>
      {releaseId}:{releaseTitle}
      {faceApprovals}
    </div>
  ),
  ReleaseTaskPageSkeleton: () => (
    <div data-testid='release-task-page-skeleton'>Loading tasks</div>
  ),
}));

vi.mock(
  '@/components/features/dashboard/tasks/TasksUpgradeInterstitial',
  () => ({
    ReleasePlanUpgradeInterstitial: ({
      releaseTitle,
    }: {
      releaseTitle?: string | null;
    }) => (
      <div data-testid='release-plan-upgrade-interstitial'>{releaseTitle}</div>
    ),
  })
);

import { saveFaceApprovals } from '@/app/app/(shell)/releases/[releaseId]/tasks/face-approval-actions';
import CanonicalReleaseTasksPage from '@/app/app/(shell)/releases/[releaseId]/tasks/page';

function setupReleaseQueryRows(rows: Array<Record<string, unknown>>) {
  mockDbRows.rows = rows;
  mockDbSelect.mockImplementation(() => ({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        limit: vi.fn().mockResolvedValue(mockDbRows.rows),
      }),
    }),
  }));
}

async function renderResolvedTasksContent() {
  const tree = await CanonicalReleaseTasksPage({
    params: Promise.resolve({ releaseId: 'release_1' }),
  });
  const tasksContentElement = (tree as React.ReactElement).props.children;
  const resolvedElement = await tasksContentElement.type(
    tasksContentElement.props
  );
  render(resolvedElement);
  return resolvedElement.props.artworkFaceReview;
}

describe('release tasks page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadAppShellRouteContext.mockResolvedValue({
      ok: true,
      profileId: 'profile_1',
      userId: 'user_1',
      dashboardData: {},
    });
    mockGetCurrentUserEntitlements.mockResolvedValue({
      isAdmin: false,
      canAccessTasksWorkspace: false,
      canAccessMetadataSubmissionAgent: false,
    });
    setupReleaseQueryRows([
      {
        title: 'My Release',
        artworkUrl: 'https://i.scdn.co/image/artwork',
        releaseDate: new Date('2025-06-01T00:00:00.000Z'),
      },
    ]);
  });

  it('renders the upgrade interstitial for locked users', async () => {
    await renderResolvedTasksContent();

    expect(mockLoadAppShellRouteContext).toHaveBeenCalledWith({
      route: '/app/releases/release_1/tasks',
      dashboardErrorLogMessage:
        'Dashboard data load failed on release tasks page',
      dashboardErrorMessage:
        'Failed to load release task data. Please refresh the page.',
    });
    expect(
      screen.getByTestId('release-plan-upgrade-interstitial')
    ).toHaveTextContent('My Release');
    expect(screen.queryByTestId('release-task-page')).not.toBeInTheDocument();
  });

  it('loads the saved face lists for a music video', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValueOnce({
      canAccessTasksWorkspace: true,
    });
    setupReleaseQueryRows([{ title: 'Video', releaseType: 'music_video' }]);
    mockDbSelect.mockImplementationOnce(() => ({
      from: () => ({
        where: () => ({
          limit: async () => [{ title: 'Video', releaseType: 'music_video' }],
        }),
      }),
    }));
    mockDbRows.rows = [
      {
        faces: { approved: ['Scene 1'], unapproved: ['Scene 2'] },
        revision: 2,
      },
    ];

    await renderResolvedTasksContent();

    expect(screen.getByRole('textbox', { name: 'Approved' })).toHaveValue(
      'Scene 1'
    );
    expect(screen.getByRole('textbox', { name: 'Unapproved' })).toHaveValue(
      'Scene 2'
    );
  });

  it('keeps archived release tasks accessible without opening the roster', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValueOnce({
      canAccessTasksWorkspace: true,
    });
    setupReleaseQueryRows([
      {
        title: 'Archived Video',
        releaseType: 'music_video',
        deletedAt: new Date('2026-12-01T00:00:00.000Z'),
      },
    ]);

    await renderResolvedTasksContent();

    expect(screen.getByTestId('release-task-page')).toHaveTextContent(
      'Archived Video'
    );
    expect(screen.queryByRole('region', { name: 'Face Approvals' })).toBeNull();
    expect(mockDbSelect).toHaveBeenCalledOnce();
  });

  it('rejects writes when the selected creator does not own the release', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValueOnce({
      canAccessTasksWorkspace: true,
    });
    setupReleaseQueryRows([]);

    const result = await saveFaceApprovals(
      '07ccaf8b-932d-478c-b24e-73704ece9d7b',
      {
        revision: 0,
        faces: { approved: [], unapproved: ['Scene 1'] },
      }
    );

    expect(result.ok).toBe(false);
    expect(mockDbInsert).not.toHaveBeenCalled();
    expect(mockDbUpdate).not.toHaveBeenCalled();
  });

  it('stores a new roster for the release and returns its initial revision', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValueOnce({
      canAccessTasksWorkspace: true,
    });
    setupReleaseQueryRows([{ releaseType: 'music_video' }]);
    const values = vi.fn().mockReturnValue({
      onConflictDoNothing: () => ({ returning: async () => [{ revision: 1 }] }),
    });
    mockDbInsert.mockReturnValueOnce({ values });
    const releaseId = '07ccaf8b-932d-478c-b24e-73704ece9d7b';
    const faces = { approved: ['Scene 1'], unapproved: ['Scene 2'] };

    const result = await saveFaceApprovals(releaseId, { revision: 0, faces });

    expect(values).toHaveBeenCalledWith({ releaseId, revision: 1, faces });
    expect(result).toEqual({ ok: true, revision: 1 });
  });

  it('rejects conflicting approvals when submitted directly to the server', async () => {
    const result = await saveFaceApprovals(
      '07ccaf8b-932d-478c-b24e-73704ece9d7b',
      {
        revision: 0,
        faces: { approved: [' Scene 1 '], unapproved: ['scene 1'] },
      }
    );

    expect(result).toEqual({
      ok: false,
      message: 'Give each face a unique label across both lists.',
    });
    expect(mockDbInsert).not.toHaveBeenCalled();
  });

  it('rejects stale writes without overwriting the saved roster', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValueOnce({
      canAccessTasksWorkspace: true,
    });
    setupReleaseQueryRows([{ releaseType: 'music_video' }]);
    mockDbUpdate.mockReturnValueOnce({
      set: () => ({ where: () => ({ returning: async () => [] }) }),
    });

    const result = await saveFaceApprovals(
      '07ccaf8b-932d-478c-b24e-73704ece9d7b',
      {
        revision: 1,
        faces: { approved: ['Scene 1'], unapproved: [] },
      }
    );

    expect(result).toMatchObject({
      ok: false,
      message: expect.stringContaining('changed elsewhere'),
    });
    expect(mockDbInsert).not.toHaveBeenCalled();
  });

  it('renders the release task page for entitled users', async () => {
    mockGetCurrentUserEntitlements.mockResolvedValueOnce({
      isAdmin: false,
      canAccessTasksWorkspace: true,
      canAccessMetadataSubmissionAgent: false,
    });

    const artworkFaceReview = await renderResolvedTasksContent();

    expect(screen.getByTestId('release-task-page')).toHaveTextContent(
      'release_1:My Release'
    );
    expect(artworkFaceReview).toMatchObject({
      props: {
        releaseId: 'release_1',
        artworkUrl: 'https://i.scdn.co/image/artwork',
        savedReview: null,
        saveReview: expect.any(Function),
      },
    });
  });

  it('keeps release task shell/profile loading on the shared route context', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'app/app/(shell)/releases/[releaseId]/tasks/ReleaseTasksRoute.tsx'
      ),
      'utf8'
    );

    expect(source).toContain('loadAppShellRouteContext');
    expect(source).toContain('buildReleaseTasksRoute');
    expect(source).toContain('loadReleaseTaskRouteRelease');
    expect(source).not.toContain('getCurrentUserProfile');
    expect(source).not.toContain('getDashboardShellData');
    expect(source).not.toContain('getDashboardDataEssential');
    expect(source).not.toContain('drizzle-orm');
    expect(source).not.toContain('@/lib/db');
    expect(source).not.toContain('@/lib/db/schema/content');
    expect(source).not.toContain('discogReleases');
  });
});
