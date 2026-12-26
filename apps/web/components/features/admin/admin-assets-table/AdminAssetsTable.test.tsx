import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminAssetRow } from '@/lib/admin/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { avatarBindings } from '@/tests/utils/avatar-bindings';
import { AdminAssetsTable } from './AdminAssetsTable';
import { assets as storyAssets } from './story-fixtures';

const {
  mockStartImpersonation,
  mockUseAdminAssetsInfiniteQuery,
  mockSetFilters,
} = vi.hoisted(() => ({
  mockStartImpersonation: vi.fn(),
  mockUseAdminAssetsInfiniteQuery: vi.fn(),
  mockSetFilters: vi.fn(),
}));

vi.mock('nuqs', () => ({
  parseAsString: {},
  parseAsStringLiteral: () => ({ withDefault: (value: unknown) => value }),
  useQueryStates: () => [{}, mockSetFilters],
}));

vi.mock('@/lib/queries', () => ({
  useAdminAssetsInfiniteQuery: mockUseAdminAssetsInfiniteQuery,
  useStartImpersonationMutation: () => ({ mutate: mockStartImpersonation }),
}));

vi.mock('@/components/organisms/table', () => ({
  TABLE_CELL_MULTILINE_CONTENT_CLASSNAME: 'whitespace-normal',
  PAGE_TOOLBAR_END_GROUP_CLASS: '',
  PAGE_TOOLBAR_META_TEXT_CLASS: '',
  TableEmptyState: ({ heading }: { readonly heading: string }) => (
    <p>{heading}</p>
  ),
  TableSearchBar: ({
    onChange,
    placeholder,
  }: {
    readonly onChange: (value: string) => void;
    readonly placeholder: string;
  }) => (
    <input
      aria-label={placeholder}
      onChange={event => onChange(event.currentTarget.value)}
    />
  ),
}));

interface TestColumn {
  readonly meta?: { readonly cellContentClassName?: string };
  readonly id?: string;
  readonly cell?: (context: {
    readonly row: { readonly original: AdminAssetRow };
    readonly getValue?: () => unknown;
  }) => ReactNode;
}

vi.mock('@/features/admin/table/AdminDataTable', () => ({
  AdminDataTable: ({
    columns,
    data,
    emptyState,
    getContextMenuItems,
  }: {
    readonly columns: TestColumn[];
    readonly data: AdminAssetRow[];
    readonly emptyState?: ReactNode;
    readonly getContextMenuItems?: (row: AdminAssetRow) => {
      readonly id: string;
      readonly label: string;
      readonly onClick: () => void;
    }[];
  }) => (
    <div
      data-testid='admin-data-table'
      data-multiline-columns={columns
        .filter(column =>
          column.meta?.cellContentClassName?.includes('whitespace-normal')
        )
        .map(column => column.id)
        .join(',')}
    >
      {data.length === 0
        ? emptyState
        : data.map(row => (
            <div key={`${row.assetType}:${row.id}`}>
              {columns.map((column, columnIndex) => (
                <span key={column.id ?? columnIndex}>
                  {column.cell?.({
                    row: { original: row },
                    getValue: () =>
                      column.id ? row[column.id as keyof AdminAssetRow] : null,
                  })}
                </span>
              ))}
              {getContextMenuItems?.(row).map(item => (
                <button type='button' key={item.id} onClick={item.onClick}>
                  {item.label}
                </button>
              ))}
            </div>
          ))}
    </div>
  ),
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

vi.mock('@jovie/ui', async importOriginal => {
  const actual = await importOriginal<typeof import('@jovie/ui')>();
  return {
    ...actual,
    Select: ({
      onValueChange,
    }: {
      readonly onValueChange: (value: string) => void;
    }) => (
      <button type='button' onClick={() => onValueChange('release')}>
        select
      </button>
    ),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: () => null,
    SelectItem: () => null,
  };
});

const asset = (overrides: Partial<AdminAssetRow> = {}): AdminAssetRow => ({
  id: 'asset-1',
  assetType: 'release',
  title: 'First Light',
  subtitle: 'Single · 2026',
  href: 'https://jovie.local/r/first-light',
  thumbnailUrl: 'https://img.example.com/art.png',
  status: 'active',
  sourceType: 'manual',
  isExplicit: true,
  issues: ['No artwork'],
  createdAt: new Date('2026-08-22T00:00:00.000Z'),
  ownerUsername: 'alpha',
  ownerDisplayName: 'Alpha Artist',
  ownerAvatarUrl: 'https://img.example.com/av.png',
  ownerUserId: 'user-alpha',
  ownerIsVerified: true,
  ...overrides,
});

const orphanLink = asset({
  id: 'asset-2',
  assetType: 'link',
  title: 'Spotify',
  subtitle: null,
  thumbnailUrl: null,
  isExplicit: false,
  issues: [],
  createdAt: '2026-08-01T00:00:00.000Z' as unknown as Date,
  ownerUsername: null,
  ownerDisplayName: null,
  ownerAvatarUrl: null,
  ownerUserId: null,
  ownerIsVerified: false,
});

const baseProps = {
  assets: [asset(), orphanLink],
  pageSize: 20,
  total: 2,
  search: '',
  sort: 'created_desc' as const,
  type: 'all' as const,
  issues: 'all' as const,
  verified: 'all' as const,
};

describe('AdminAssetsTable', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAdminAssetsInfiniteQuery.mockReturnValue({
      data: { pages: [{ rows: baseProps.assets, total: 2 }] },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders asset rows, owner identity, and context menu actions', async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    const openSpy = vi.spyOn(globalThis, 'open').mockImplementation(() => null);
    render(<AdminAssetsTable {...baseProps} />);
    expect(screen.getAllByText('First Light').length).toBeGreaterThan(0);
    expect(screen.getAllByText('@alpha').length).toBeGreaterThan(0);
    expect(screen.getAllByText('No owner').length).toBeGreaterThan(0);
    expect(screen.getByText('2 assets')).toBeInTheDocument();
    expect(screen.getByTestId('admin-data-table')).toHaveAttribute(
      'data-multiline-columns',
      'asset,issues,owner'
    );
    await user.click(screen.getAllByText('Open Asset')[0] as HTMLElement);
    expect(openSpy).toHaveBeenCalledWith(
      'https://jovie.local/r/first-light',
      '_blank'
    );
    await user.click(screen.getAllByText('Impersonate')[0] as HTMLElement);
    expect(mockStartImpersonation).toHaveBeenCalledWith(
      { targetUserId: 'user-alpha' },
      expect.objectContaining({ onSuccess: expect.any(Function) })
    );
    const options = mockStartImpersonation.mock.calls[0]?.[1] as {
      readonly onSuccess: () => void;
    };
    options.onSuccess();
    expect(assign).toHaveBeenCalledWith('/app');
    openSpy.mockRestore();
  });

  it('writes filter changes to the URL query state', async () => {
    const user = userEvent.setup();
    render(<AdminAssetsTable {...baseProps} />);
    await user.type(screen.getByLabelText('Search title, owner, URL…'), 'a');
    expect(mockSetFilters).toHaveBeenLastCalledWith({ q: 'a' });
    for (const select of screen.getAllByText('select')) {
      await user.click(select);
    }
    expect(mockSetFilters).toHaveBeenCalledWith({ type: 'release' });
    expect(mockSetFilters).toHaveBeenCalledWith({ issues: 'release' });
    expect(mockSetFilters).toHaveBeenCalledWith({ verified: 'release' });
  });

  it('shows type badges on a neutral surface and thumbnails with dimensions', () => {
    const { container } = render(<AdminAssetsTable {...baseProps} />);
    const badge = screen.getAllByText('Release')[0];
    expect(badge?.className).toContain('bg-secondary-token/10');
    expect(badge?.className).not.toMatch(/(blue|purple|emerald|amber)-/);
    const thumb = container.querySelector('img');
    expect(thumb).toHaveAttribute('width', '36');
    expect(thumb).toHaveAttribute('height', '36');
  });

  it('has no accessibility violations with rows and when empty', async () => {
    const { container, unmount } = render(<AdminAssetsTable {...baseProps} />);
    await expectNoA11yViolations(container);
    unmount();
    mockUseAdminAssetsInfiniteQuery.mockReturnValue({
      data: { pages: [{ rows: [], total: 0 }] },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
    });
    const empty = render(
      <AdminAssetsTable {...baseProps} assets={[]} total={0} />
    );
    await expectNoA11yViolations(empty.container);
  });

  it('renders an empty state when no assets match', () => {
    mockUseAdminAssetsInfiniteQuery.mockReturnValue({
      data: { pages: [{ rows: [], total: 0 }] },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
    });
    render(<AdminAssetsTable {...baseProps} assets={[]} total={0} />);
    expect(
      screen.getByText('No assets match these filters')
    ).toBeInTheDocument();
  });

  it('supports the story fixture row shape', () => {
    expect(storyAssets.length).toBeGreaterThan(0);
    mockUseAdminAssetsInfiniteQuery.mockReturnValue({
      data: { pages: [{ rows: storyAssets, total: storyAssets.length }] },
      fetchNextPage: vi.fn(),
      hasNextPage: false,
      isFetchingNextPage: false,
    });
    render(<AdminAssetsTable {...baseProps} assets={storyAssets} />);
    expect(screen.getAllByText('Signal Bloom').length).toBeGreaterThan(0);
  });

  it('renders issue flags with the error token, not raw red-* (JOV-6773)', () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        'components/features/admin/admin-assets-table/AdminAssetsTable.tsx'
      ),
      'utf8'
    );

    expect(source).not.toMatch(/\bred-\d/);
    expect(source).toContain('TableIssueSummary');
    expect(source).toContain("rowMode='compact'");
  });
});

it('forwards the stable person identity to avatar fallbacks', () => {
  expect(
    avatarBindings(
      'components/features/admin/admin-assets-table/AdminAssetsTable.tsx'
    )
  ).toEqual(['asset.ownerUserId ?? undefined']);
});
