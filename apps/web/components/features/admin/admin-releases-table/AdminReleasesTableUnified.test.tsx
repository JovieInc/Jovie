import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminReleaseRow } from '@/lib/admin/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { avatarBindings } from '@/tests/utils/avatar-bindings';
import { AdminReleasesTableUnified } from './AdminReleasesTableUnified';

const { mockStartImpersonation, mockUseAdminReleasesInfiniteQuery } =
  vi.hoisted(() => ({
    mockStartImpersonation: vi.fn(),
    mockUseAdminReleasesInfiniteQuery: vi.fn(),
  }));

vi.mock('@/components/organisms/table', () => ({
  TABLE_CELL_MULTILINE_CONTENT_CLASSNAME: 'whitespace-normal',
  createMultiFieldFilterFn: () => () => true,
  PAGE_TOOLBAR_END_GROUP_CLASS: '',
  PAGE_TOOLBAR_META_TEXT_CLASS: '',
  TableEmptyState: ({
    description,
    heading,
  }: {
    readonly description: string;
    readonly heading: string;
  }) => (
    <div>
      <p>{heading}</p>
      <p>{description}</p>
    </div>
  ),
}));

vi.mock('@/features/admin/table/AdminDataTable', () => ({
  AdminDataTable: ({
    columns,
    data,
    getContextMenuItems,
    getRowId,
  }: {
    readonly columns: Array<{
      readonly meta?: { readonly cellContentClassName?: string };
      readonly accessorKey?: string;
      readonly cell?: (context: {
        readonly getValue?: () => AdminReleaseRow['releaseDate'];
        readonly row: { readonly original: AdminReleaseRow };
      }) => ReactNode;
      readonly id?: string;
    }>;
    readonly data: AdminReleaseRow[];
    readonly getContextMenuItems?: (row: AdminReleaseRow) => {
      readonly id: string;
      readonly label: string;
      readonly onClick: () => void;
    }[];
    readonly getRowId: (row: AdminReleaseRow) => string;
  }) => {
    const releaseDay = columns.find(
      column => column.accessorKey === 'releaseDate'
    );
    const artistColumn = columns.find(column => column.id === 'artist');
    return (
      <div
        data-testid='admin-data-table'
        data-multiline-columns={columns
          .filter(column =>
            column.meta?.cellContentClassName?.includes('whitespace-normal')
          )
          .map(column => column.id)
          .join(',')}
      >
        {data.map(row => (
          <div key={getRowId(row)}>
            {releaseDay?.cell?.({
              row: { original: row },
              getValue: () => row.releaseDate,
            })}
            {artistColumn?.cell?.({ row: { original: row } })}
            {getContextMenuItems?.(row).map(item => (
              <button type='button' key={item.id} onClick={item.onClick}>
                {item.label}
              </button>
            ))}
          </div>
        ))}
      </div>
    );
  },
}));

vi.mock('@/features/admin/table/AdminTableHeader', () => ({
  AdminTableSubheader: ({ children }: { readonly children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock('@/features/admin/table/AdminTableShell', () => ({
  AdminTableShell: ({
    children,
    toolbar,
  }: {
    readonly children: (props: {
      readonly headerElevated: boolean;
      readonly stickyTopPx: number;
    }) => ReactNode;
    readonly toolbar?: ReactNode;
  }) => (
    <section>
      {toolbar}
      {children({ headerElevated: false, stickyTopPx: 0 })}
    </section>
  ),
}));

vi.mock('@/lib/queries', () => ({
  useAdminReleasesInfiniteQuery: mockUseAdminReleasesInfiniteQuery,
  useStartImpersonationMutation: () => ({ mutate: mockStartImpersonation }),
}));

const release: AdminReleaseRow = {
  id: 'release-1',
  title: 'First Light',
  slug: 'first-light',
  releaseType: 'single',
  releaseDate: new Date('2026-08-21T00:00:00.000Z'),
  artworkUrl: null,
  totalTracks: 1,
  isExplicit: false,
  label: 'Signal Works',
  upc: '123456789012',
  sourceType: 'manual',
  spotifyPopularity: 42,
  createdAt: new Date('2026-08-22T00:00:00.000Z'),
  creatorProfileId: 'profile-alpha',
  artistUsername: 'alpha',
  artistDisplayName: 'Alpha Artist',
  artistAvatarUrl: null,
  artistUserId: 'user-alpha',
  providerCount: 3,
  missingArtwork: false,
  noProviders: false,
  noUpc: false,
  zeroTracks: false,
};

describe('AdminReleasesTableUnified artist identity rows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAdminReleasesInfiniteQuery.mockReturnValue({
      data: {
        pages: [{ rows: [release], total: 1 }],
      },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
    });
  });

  it('renders artist identity with the canonical ui Avatar composite and fallback glyph', () => {
    const { container } = render(
      <AdminReleasesTableUnified
        releases={[release]}
        pageSize={20}
        total={1}
        search=''
        sort='release_date_desc'
      />
    );

    expect(screen.getByText('Aug 21, 2026')).toBeInTheDocument();
    // The row composes the @jovie/ui Avatar atoms (person shape, md size by
    // contract) — wrapper sizing classes (size-/h-/w-) are banned by the
    // Avatar contract ratchet, so the caller passes the size prop instead.
    const avatarRoot = container.querySelector("span[data-shape='person']");
    expect(avatarRoot).not.toBeNull();
    expect(screen.getByTestId('admin-data-table')).toHaveAttribute(
      'data-multiline-columns',
      'release,issues,artist'
    );
    expect(avatarRoot).toHaveAttribute('data-size', 'md');
    expect(avatarRoot).toHaveAttribute('data-shape', 'person');
    expect(avatarRoot).toHaveStyle({ width: '24px', height: '24px' });
    expect(avatarRoot?.className).not.toMatch(/\b(?:size|h|w)-/);

    // No artwork URL -> no <img>; fallback renders the identity glyph.
    expect(container.querySelector('img')).toBeNull();
    expect(avatarRoot?.querySelector('svg')).not.toBeNull();

    expect(screen.getByText('@alpha')).toBeInTheDocument();
    expect(screen.getByText('Alpha Artist')).toBeInTheDocument();
  });

  it('renders the artist avatar image when an artwork URL exists', () => {
    const withAvatar: AdminReleaseRow = {
      ...release,
      artistAvatarUrl: 'https://cdn.jov.ie/alpha.jpg',
    };
    // The table renders from the query payload, so seed the mock with the
    // avatar-bearing row before rendering.
    mockUseAdminReleasesInfiniteQuery.mockReturnValue({
      data: { pages: [{ rows: [withAvatar], total: 1 }] },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
    });

    const { container } = render(
      <AdminReleasesTableUnified
        releases={[withAvatar]}
        pageSize={20}
        total={1}
        search=''
        sort='release_date_desc'
      />
    );

    const image = container.querySelector('img');
    expect(image).not.toBeNull();
    expect(image).toHaveAttribute('src', 'https://cdn.jov.ie/alpha.jpg');
    expect(image).toHaveAttribute('alt', '');
  });

  it('starts impersonation with the release owner user ID', async () => {
    const user = userEvent.setup();
    render(
      <AdminReleasesTableUnified
        releases={[release]}
        pageSize={20}
        total={1}
        search=''
        sort='release_date_desc'
      />
    );

    await user.click(screen.getByRole('button', { name: 'Impersonate' }));

    expect(mockStartImpersonation).toHaveBeenCalledWith(
      { targetUserId: 'user-alpha' },
      expect.objectContaining({ onSuccess: expect.any(Function) })
    );
  });

  it('routes table API imports through the v9 compat adapter', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'components/features/admin/admin-releases-table/AdminReleasesTableUnified.tsx'
      ),
      'utf8'
    );

    expect(source).toContain("'@/lib/tanstack-table'");
    expect(source).not.toContain("'@tanstack/react-table'");
    expect(source).toContain("rowMode='compact'");
  });

  it('renders issue/provider-count flags with the error token, not raw red-* (JOV-6773)', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'components/features/admin/admin-releases-table/AdminReleasesTableUnified.tsx'
      ),
      'utf8'
    );

    expect(source).not.toMatch(/\bred-\d/);
    expect(source).toContain('TableIssueSummary');
  });

  it('has no accessibility violations with a row and with no rows', async () => {
    const { container, unmount } = render(
      <AdminReleasesTableUnified
        releases={[release]}
        pageSize={20}
        total={1}
        search=''
        sort='release_date_desc'
      />
    );
    await expectNoA11yViolations(container);
    unmount();
    mockUseAdminReleasesInfiniteQuery.mockReturnValue({
      data: { pages: [{ rows: [], total: 0 }] },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
    });
    const empty = render(
      <AdminReleasesTableUnified
        releases={[]}
        pageSize={20}
        total={0}
        search=''
        sort='release_date_desc'
      />
    );
    await expectNoA11yViolations(empty.container);
  });

  it('paints release and source badges on one neutral surface with sized artwork', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'components/features/admin/admin-releases-table/AdminReleasesTableUnified.tsx'
      ),
      'utf8'
    );

    expect(source).not.toMatch(/\b(?:blue|purple|emerald|amber)-\d/);
    expect(source).toContain('width={36}');
    expect(source).toContain('height={36}');
  });
});

it('forwards the stable person identity to avatar fallbacks', () => {
  expect(
    avatarBindings(
      'components/features/admin/admin-releases-table/AdminReleasesTableUnified.tsx'
    )
  ).toEqual(['release.creatorProfileId']);
});
