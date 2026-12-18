import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import AdminPeoplePage from './page';

const {
  mockAdminAssetsPageWrapper,
  mockAdminContactsTable,
  mockAdminPage,
  mockGetAdminAssets,
  mockGetTaggedPeople,
  mockParse,
} = vi.hoisted(() => ({
  mockAdminAssetsPageWrapper: vi.fn(() => null),
  mockAdminContactsTable: vi.fn(() => null),
  mockGetTaggedPeople: vi.fn(),
  mockAdminPage: vi.fn(({ children }: { children: ReactNode }) => children),
  mockGetAdminAssets: vi.fn(),
  mockParse: vi.fn(
    (): Record<string, unknown> => ({
      page: 2,
      pageSize: 50,
      view: 'assets',
      sort: 'title_asc',
      q: 'first',
      stage: null,
      tag: null,
      type: 'release',
      issues: 'issues',
      verified: 'verified',
    })
  ),
}));

vi.mock('next/dynamic', () => ({
  default: () => mockAdminAssetsPageWrapper,
}));
vi.mock('@/components/features/admin/AdminPeopleRightPanelProvider', () => ({
  AdminPeopleRightPanelProvider: ({ children }: { children: ReactNode }) =>
    children,
}));
vi.mock('@/components/features/admin/admin-assets-table', () => ({
  AdminAssetsPageWrapper: mockAdminAssetsPageWrapper,
}));
vi.mock(
  '@/components/features/admin/admin-creator-profiles/AdminCreatorsPageWrapper',
  () => ({ AdminCreatorsPageWrapper: () => null })
);
vi.mock('@/components/features/admin/admin-releases-table', () => ({
  AdminReleasesPageWrapper: () => null,
}));
vi.mock(
  '@/components/features/admin/admin-users-table/AdminUsersTableUnified',
  () => ({ AdminUsersTableUnified: () => null })
);
vi.mock(
  '@/components/features/admin/contacts-table/AdminContactsTable',
  () => ({ AdminContactsTable: mockAdminContactsTable })
);
vi.mock(
  '@/components/features/admin/feedback-table/AdminFeedbackTable',
  () => ({
    AdminFeedbackTable: () => null,
  })
);
vi.mock('@/components/features/admin/layout/AdminPage', () => ({
  AdminPage: mockAdminPage,
}));
vi.mock('@/components/features/admin/WaitlistMetrics', () => ({
  WaitlistMetrics: () => null,
}));
vi.mock('@/components/features/admin/WaitlistSettingsPanel', () => ({
  WaitlistSettingsPanel: () => null,
}));
vi.mock(
  '@/components/features/admin/waitlist-table/AdminWaitlistTableWithViews',
  () => ({ AdminWaitlistTableWithViews: () => null })
);
vi.mock('@/constants/admin-navigation', () => ({
  adminPeopleViews: ['assets'],
  buildAdminPeopleHref: (view: string) => `/admin/people?view=${view}`,
  getAdminPeopleViewLabel: (view: string) => view,
  isAdminPeopleView: (view: string) => view === 'assets',
}));
vi.mock('@/lib/admin/assets', () => ({
  adminAssetSortFields: [
    'created_desc',
    'created_asc',
    'title_asc',
    'title_desc',
  ],
  getAdminAssets: mockGetAdminAssets,
}));
vi.mock('@/lib/admin/contacts', () => ({ getCanonicalContacts: vi.fn() }));
vi.mock('@/lib/admin/tagged-people', () => ({
  getContactTagCounts: vi
    .fn()
    .mockResolvedValue([{ tag: 'fundraising', count: 1 }]),
  getTaggedPeople: mockGetTaggedPeople,
}));
vi.mock('@/lib/admin/creator-profiles', () => ({
  getAdminCreatorProfiles: vi.fn(),
}));
vi.mock('@/lib/admin/page-access', () => ({
  requireCurrentAdminPageAccess: vi.fn().mockResolvedValue('user_admin'),
}));
vi.mock('@/lib/admin/releases', () => ({ getAdminReleases: vi.fn() }));
vi.mock('@/lib/admin/users', () => ({ getAdminUsers: vi.fn() }));
vi.mock('@/lib/admin/waitlist', () => ({
  getAdminWaitlistEntries: vi.fn(),
  getWaitlistIntegritySummary: vi.fn(),
  getWaitlistMetrics: vi.fn(),
}));
vi.mock('@/lib/admin/waitlist-gate-funnel', () => ({
  getWaitlistGateFunnel: vi.fn(),
}));
vi.mock('@/lib/feedback', () => ({
  getAdminFeedbackItemsResult: vi.fn(),
}));
vi.mock('@/lib/nuqs', () => ({
  adminCreatorsSortFields: ['created_desc'],
  adminPeopleSearchParams: { parse: mockParse },
  adminReleasesSortFields: ['release_date_desc'],
  adminUsersSortFields: ['created_desc'],
}));

describe('AdminPeoplePage assets view', () => {
  it('loads canonical assets and renders the asset table', async () => {
    mockGetAdminAssets.mockResolvedValue({
      assets: [{ id: 'asset-1' }],
      pageSize: 50,
      total: 1,
    });

    const tree = await AdminPeoplePage({ searchParams: Promise.resolve({}) });

    expect(mockGetAdminAssets).toHaveBeenCalledWith({
      page: 2,
      pageSize: 50,
      search: 'first',
      sort: 'title_asc',
      type: 'release',
      issues: 'issues',
      verified: 'verified',
    });
    const provider = tree.props.children;
    const assetsTable = provider.props.children;
    expect(assetsTable.type).toBe(mockAdminAssetsPageWrapper);
    expect(assetsTable.props).toEqual({
      assets: [{ id: 'asset-1' }],
      pageSize: 50,
      total: 1,
      search: 'first',
      sort: 'title_asc',
      type: 'release',
      issues: 'issues',
      verified: 'verified',
    });
    expect(tree.type).toBe(mockAdminPage);
    expect(tree.props.tabs).toEqual(
      expect.objectContaining({
        clearOnPrimaryChange: ['type', 'issues', 'verified', 'key'],
        value: 'assets',
      })
    );
  });
});

describe('AdminPeoplePage contacts tag view (JOV-17532)', () => {
  it('lists tagged people from contacts, including network people', async () => {
    mockParse.mockReturnValueOnce({
      page: 1,
      pageSize: 50,
      view: 'contacts',
      sort: 'created_desc',
      q: '',
      stage: null,
      tag: 'fundraising',
    });
    mockGetTaggedPeople.mockResolvedValue({
      people: [
        {
          dedupeKey: 'handle:synthetic-angel',
          stage: 'suggested',
          displayName: 'Synthetic Angel',
          email: null,
          handle: 'synthetic-angel',
          avatarUrl: null,
          purposeTags: ['fundraising'],
          sourceTags: ['bookface'],
          segment: 'network',
          certifiedAt: null,
          stageAt: null,
          activityAt: null,
          firstSeenAt: null,
          userId: null,
          creatorProfileId: null,
          leadId: null,
          waitlistEntryId: null,
        },
      ],
      total: 1,
      metrics: { total: 1, suggested: 1 },
    });

    const tree = await AdminPeoplePage({ searchParams: Promise.resolve({}) });
    const table = tree.props.children.props.children;

    expect(mockGetTaggedPeople).toHaveBeenCalledWith({
      tag: 'fundraising',
      page: 1,
      pageSize: 50,
      search: '',
      stage: null,
    });
    expect(table.type).toBe(mockAdminContactsTable);
    expect(table.props.tag).toBe('fundraising');
    expect(table.props.tagOptions).toEqual([{ tag: 'fundraising', count: 1 }]);
    expect(table.props.rows[0]).toMatchObject({
      dedupeKey: 'handle:synthetic-angel',
      tags: ['fundraising', 'bookface'],
      sources: ['bookface'],
      network: true,
    });
  });
});
