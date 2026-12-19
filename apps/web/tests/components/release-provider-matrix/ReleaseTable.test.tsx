import { render, screen } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ReleaseTable } from '@/features/dashboard/organisms/release-provider-matrix/ReleaseTable';
import { ReleaseTableWithTracks } from '@/features/dashboard/organisms/release-provider-matrix/ReleaseTableWithTracks';
import {
  resolveTableRowHeightPx,
  TABLE_ROW_MODES,
  type TableRowMode,
} from '@/lib/constants/table-row-geometry';
import type { ProviderKey } from '@/lib/discography/types';
import { createMockRelease } from '@/tests/test-utils/factories';

const tableCapture = vi.hoisted(() => ({
  rowHeight: undefined as number | undefined,
  rowMode: undefined as TableRowMode | undefined,
  columns: [] as Array<{
    id?: string;
    meta?: {
      primary?: boolean;
      priority?: number;
      minWidth?: number;
      compact?: (row: { releaseDate?: string | null }) => string | null;
    };
  }>,
}));

const expandedTrackRows = [
  {
    id: 'track-1',
    releaseId: 'release_1',
    title: 'First Track',
  },
  {
    id: 'track-2',
    releaseId: 'release_1',
    title: 'Selected Track',
  },
];

vi.mock('@/hooks/useBreakpoint', () => ({
  useBreakpointDown: () => false,
}));

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/hooks/useExpandedTracks',
  () => ({
    useExpandedTracks: () => ({
      expandedReleaseIds: new Set(['release_1']),
      isExpanded: (releaseId: string) => releaseId === 'release_1',
      isLoading: false,
      toggleExpansion: vi.fn(),
      getTracksForRelease: (releaseId: string) =>
        releaseId === 'release_1' ? expandedTrackRows : null,
    }),
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/hooks/useSortingManager',
  () => ({
    useSortingManager: () => ({
      sorting: [],
      onSortingChange: vi.fn(),
      isSorting: false,
      isLargeDataset: false,
    }),
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/utils/release-table-renderers',
  () => ({
    createExpandableReleaseCellRenderer: () => () => null,
    createReleaseCellRenderer: () => () => null,
    createRightMetaCellRenderer: () => () => null,
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/utils/release-context-actions',
  () => ({
    getReleaseContextMenuItems: () => [],
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/components',
  () => ({
    TrackRowsContainer: ({
      tracks,
      selectedTrackId,
    }: {
      tracks: Array<{ id: string; title: string }>;
      selectedTrackId?: string | null;
    }) => (
      <div data-testid='track-rows-container'>
        {tracks.map(track => (
          <div
            key={track.id}
            data-testid={`expanded-track-${track.id}`}
            data-state={selectedTrackId === track.id ? 'selected' : 'idle'}
          >
            {track.title}
          </div>
        ))}
      </div>
    ),
  })
);

vi.mock('@/components/organisms/table', () => ({
  TableEmptyState: ({
    heading,
    description,
  }: {
    heading?: string;
    description?: string;
  }) => (
    <div data-testid='table-empty-state'>
      <h3>{heading}</h3>
      <p>{description}</p>
    </div>
  ),
  UnifiedTable: ({
    data,
    columns,
    getRowId,
    getRowClassName,
    getRowTestId,
    expandedRowIds,
    renderExpandedContent,
    emptyState,
    rowHeight,
    rowMode,
  }: {
    data: Array<{ id: string }>;
    columns: unknown[];
    getRowId: (row: { id: string }) => string;
    getRowClassName: (row: { id: string }) => string;
    getRowTestId?: (row: { id: string }, index: number) => string | undefined;
    expandedRowIds?: Set<string>;
    renderExpandedContent?: (
      row: { id: string },
      columnCount: number
    ) => ReactNode;
    emptyState?: ReactNode;
    rowHeight?: number;
    rowMode?: TableRowMode;
  }) => {
    tableCapture.columns = columns as typeof tableCapture.columns;
    tableCapture.rowHeight = rowHeight;
    tableCapture.rowMode = rowMode;
    return (
      <div data-testid='unified-table'>
        {data.length === 0
          ? emptyState
          : data.map((row, index) => {
              const rowId = getRowId(row);
              return (
                <div key={rowId} data-testid={`release-row-wrapper-${rowId}`}>
                  <div
                    data-testid={getRowTestId?.(row, index)}
                    className={getRowClassName(row)}
                  />
                  {expandedRowIds?.has(rowId) ? (
                    <div data-testid={`expanded-row-${rowId}`}>
                      {renderExpandedContent?.(row, columns.length)}
                    </div>
                  ) : null}
                </div>
              );
            })}
      </div>
    );
  },
}));

vi.mock('@/components/atoms/Icon', () => ({
  Icon: () => <span data-testid='icon' />,
}));

describe('ReleaseTable', () => {
  const providerConfig = {
    spotify: { label: 'Spotify', accent: '#1DB954' },
  } as unknown as Record<ProviderKey, { label: string; accent: string }>;

  const releases = [
    createMockRelease({ id: 'release_1', title: 'Expanded Release' }),
    createMockRelease({ id: 'release_2', title: 'Selected Release' }),
  ];

  const commonProps = {
    releases,
    providerConfig,
    onCopy: vi.fn().mockResolvedValue('copied'),
    onEdit: vi.fn(),
  } satisfies Partial<ComponentProps<typeof ReleaseTable>>;

  describe.each([
    ['release list', ReleaseTable],
    ['release list with tracks', ReleaseTableWithTracks],
  ] as const)('%s density', (_name, Table) => {
    it('uses the canonical height with the named density alias', () => {
      render(<Table {...commonProps} rowMode='dense' />);

      expect(tableCapture.rowMode).toBe('dense');
      expect(tableCapture.rowHeight).toBeUndefined();
      expect(
        resolveTableRowHeightPx(tableCapture.rowMode, tableCapture.rowHeight)
      ).toBe(TABLE_ROW_MODES.compact.rowHeight);
    });

    it('uses the same canonical height when there is no named mode', () => {
      render(<Table {...commonProps} />);

      expect(tableCapture.rowMode).toBeUndefined();
      expect(tableCapture.rowHeight).toBeUndefined();
      expect(
        resolveTableRowHeightPx(tableCapture.rowMode, tableCapture.rowHeight)
      ).toBe(TABLE_ROW_MODES.compact.rowHeight);
    });
  });

  it('preserves the named density when delegating to the tracks table', async () => {
    render(<ReleaseTable {...commonProps} showTracks rowMode='dense' />);

    await screen.findByTestId('expanded-row-release_1');
    expect(tableCapture.rowMode).toBe('dense');
    expect(tableCapture.rowHeight).toBeUndefined();
  });

  it('retains dense sizing and selected tracks in the expanded table', async () => {
    render(
      <ReleaseTableWithTracks
        {...commonProps}
        rowMode='dense'
        selectedTrackId='track-2'
      />
    );

    expect(await screen.findByTestId('expanded-track-track-2')).toHaveAttribute(
      'data-state',
      'selected'
    );
    expect(tableCapture.rowMode).toBe('dense');
    expect(tableCapture.rowHeight).toBeUndefined();
  });

  it('keeps selected and expanded release rows visually distinct', async () => {
    render(
      <ReleaseTable
        {...commonProps}
        showTracks={true}
        selectedReleaseId='release_2'
      />
    );

    const expandedRow = (
      await screen.findByTestId('release-row-wrapper-release_1')
    ).querySelector('div');
    const selectedRow = (
      await screen.findByTestId('release-row-wrapper-release_2')
    ).querySelector('div');

    expect(expandedRow).toBeInTheDocument();
    expect(selectedRow).toBeInTheDocument();
    expect(expandedRow).not.toBe(selectedRow);
    expect(expandedRow).toHaveClass(
      'system-b-release-table-row',
      'system-b-release-table-row--expanded'
    );
    expect(selectedRow).toHaveClass(
      'system-b-release-table-row',
      'system-b-release-table-row--selected'
    );
  });

  it('gives idle release rows the same visible rounded hover silhouette', () => {
    render(<ReleaseTable {...commonProps} showTracks={false} />);

    const idleRow = screen
      .getByTestId('release-row-wrapper-release_1')
      .querySelector('div');
    expect(idleRow).toBeInTheDocument();
    expect(idleRow).toHaveClass(
      'system-b-release-table-row',
      'system-b-release-table-row--idle'
    );
  });

  it('passes the selected track state into expanded track rows', async () => {
    render(
      <ReleaseTable
        {...commonProps}
        showTracks={true}
        selectedTrackId='track-2'
      />
    );

    expect(
      await screen.findByTestId('expanded-row-release_1')
    ).toBeInTheDocument();
    expect(await screen.findByTestId('expanded-track-track-1')).toHaveAttribute(
      'data-state',
      'idle'
    );
    expect(await screen.findByTestId('expanded-track-track-2')).toHaveAttribute(
      'data-state',
      'selected'
    );
  });

  it('keeps the title essential and folds the date when the meta column hides', () => {
    render(<ReleaseTable {...commonProps} showTracks={false} />);

    const release = tableCapture.columns.find(
      column => column.id === 'release'
    );
    const meta = tableCapture.columns.find(column => column.id === 'meta');

    expect(release?.meta).toMatchObject({ primary: true, minWidth: 200 });
    expect(meta?.meta).toMatchObject({ priority: 1, minWidth: 260 });
    expect(
      meta?.meta?.compact?.({ releaseDate: '2025-06-01T00:00:00.000Z' })
    ).toBe('Jun 2025');
    expect(meta?.meta?.compact?.({ releaseDate: null })).toBeNull();
  });

  it('shows an actionable empty state when there are no releases', () => {
    render(<ReleaseTable {...commonProps} releases={[]} showTracks={false} />);

    expect(screen.getByText('No Releases Found')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Use the toolbar to create a release, sync from Spotify, or clear filters.'
      )
    ).toBeInTheDocument();
  });
});
