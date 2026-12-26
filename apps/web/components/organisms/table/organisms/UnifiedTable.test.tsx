import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@/lib/tanstack-table';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TableEmptyState } from '../atoms/TableEmptyState';
import { UnifiedTable } from './UnifiedTable';

type CatalogRow = {
  readonly id: string;
  readonly title: string;
  readonly artist?: string;
};

const columns: ColumnDef<CatalogRow, unknown>[] = [
  { accessorKey: 'title', header: 'Title' },
  {
    accessorKey: 'artist',
    header: 'Artist',
    cell: ({ getValue }) => (getValue() as string | undefined) ?? null,
  },
];

const RELEASES: CatalogRow[] = [
  { id: 'one', title: 'Never Say A Word', artist: 'Tim White' },
  { id: 'two', title: 'Seaside Heights' },
];

function table(data: CatalogRow[], emptyState?: ReactNode) {
  return (
    <UnifiedTable
      data={data}
      columns={columns}
      enableVirtualization={false}
      getRowId={row => row.id}
      caption='Releases'
      emptyState={emptyState}
      onRowClick={vi.fn()}
    />
  );
}

describe('UnifiedTable states', () => {
  it.each([true, false])(
    'selects only an unselected context target (selected=%s)',
    async selected => {
      const onToggleRowSelection = vi.fn();
      const onRowClick = vi.fn();
      const user = userEvent.setup();
      render(
        <UnifiedTable
          data={RELEASES}
          columns={columns}
          getRowId={row => row.id}
          enableVirtualization={false}
          rowSelection={selected ? { two: true } : {}}
          onToggleRowSelection={onToggleRowSelection}
          onRowClick={onRowClick}
          getContextMenuItems={() => [
            { id: 'view', label: 'View', onClick: vi.fn() },
          ]}
        />
      );
      const row = screen
        .getByText(RELEASES[1].title)
        .closest('tr') as HTMLElement;
      fireEvent.contextMenu(row);
      await screen.findByRole('menuitem');
      expect(onToggleRowSelection).toHaveBeenCalledTimes(selected ? 0 : 1);
      expect(onRowClick).not.toHaveBeenCalled();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(row).toHaveFocus());
    }
  );
  it('provides a named scroll stop only while the table overflows', () => {
    const table = (caption: string) => (
      <UnifiedTable
        data={RELEASES}
        columns={columns}
        caption={caption}
        enableVirtualization={false}
        getRowId={row => row.id}
      />
    );
    const { rerender } = render(table('Library'));
    const viewport = screen.getByRole('table').parentElement;
    if (!viewport) throw new Error('Missing table scroll viewport');
    expect(viewport).not.toHaveAttribute('tabindex');
    Object.defineProperty(viewport, 'scrollWidth', {
      configurable: true,
      value: 640,
    });
    rerender(table('Library tracks'));
    expect(screen.getByRole('region', { name: 'Library tracks' })).toBe(
      viewport
    );
    viewport.focus();
    expect(viewport).toHaveFocus();
    Object.defineProperty(viewport, 'clientWidth', {
      configurable: true,
      value: 640,
    });
    rerender(table('Library'));
    expect(viewport).not.toHaveAttribute('tabindex');
    expect(viewport).not.toHaveAttribute('role');
  });

  it('defaults to the canonical compact row mode', () => {
    render(table(RELEASES));
    expect(screen.getByRole('table')).toHaveAttribute(
      'data-table-row-mode',
      'compact'
    );
    expect(
      screen.getByRole('table').style.getPropertyValue('--table-row-height')
    ).toBe('40px');
  });

  it('shows the sort order without a divider when columns have no header', () => {
    render(
      <UnifiedTable
        data={RELEASES}
        columns={columns}
        hideHeader
        sorting={[{ id: 'title', desc: false }]}
        onSortingChange={vi.fn()}
      />
    );
    const status = screen
      .getByText('Sorted by Title, ascending')
      .closest('[role="status"]');
    expect(status).toHaveClass('sticky', 'mb-px');
    expect(status).not.toHaveClass('border-b');
  });

  it('keeps the pinned row first through both sort directions', async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    const third = { id: 'three', title: 'First Light' };
    render(
      <UnifiedTable
        data={[...RELEASES, third]}
        columns={columns}
        enableVirtualization={false}
        getRowId={row => row.id}
        pinnedRowId='two'
        onRowClick={onRowClick}
      />
    );

    const [first, pinned] = RELEASES;
    const titles = () =>
      screen
        .getAllByRole('row')
        .slice(1)
        .map(row => within(row).getAllByRole('cell')[0].textContent);
    const sort = screen.getByRole('button', { name: /^Title:/ });

    expect(titles()).toEqual([pinned.title, first.title, third.title]);
    await user.click(sort);
    expect(titles()).toEqual([pinned.title, third.title, first.title]);
    await user.click(sort);
    expect(titles()).toEqual([pinned.title, first.title, third.title]);

    await user.click(screen.getByRole('cell', { name: pinned.title }));
    expect(onRowClick).toHaveBeenCalledWith(pinned);
  });

  it('opens a row with missing values on click', async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(
      <UnifiedTable
        data={RELEASES}
        columns={columns}
        enableVirtualization={false}
        getRowId={row => row.id}
        onRowClick={onRowClick}
      />
    );

    await user.click(screen.getByRole('cell', { name: 'Seaside Heights' }));
    expect(onRowClick).toHaveBeenCalledWith(RELEASES[1]);
  });

  it('shows the caller empty state and runs its action when there are no rows', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      table(
        [],
        <TableEmptyState
          variant='error'
          heading='You are offline'
          action={{ label: 'Try Again', onClick: onRetry }}
        />
      )
    );

    expect(screen.getByRole('columnheader', { name: 'Title' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['rows with a missing value', table(RELEASES)],
    [
      'an empty state',
      table(
        [],
        <TableEmptyState
          heading='No releases yet'
          action={{ label: 'Add Release', onClick: () => undefined }}
        />
      ),
    ],
    [
      'an offline empty state',
      table([], <TableEmptyState variant='error' heading='You are offline' />),
    ],
    [
      'a permission empty state',
      table(
        [],
        <TableEmptyState
          variant='permission'
          heading='You do not have access to these releases'
        />
      ),
    ],
    [
      'long values',
      table([
        {
          id: 'long',
          title:
            'First Light (Extended Anniversary Remaster featuring The Midnight Orchestra)',
          artist:
            'The Extraordinarily Long Named Midnight Orchestra Collective',
        },
      ]),
    ],
    [
      'rtl rows',
      <div key='rtl' dir='rtl' lang='ar'>
        {table([{ id: 'ar', title: 'أول ضوء', artist: 'فرقة منتصف الليل' }])}
      </div>,
    ],
  ])('has no accessibility violations with %s', async (_name, ui) => {
    const { container } = render(ui);
    await expectNoA11yViolations(container);
  });
});

describe('UnifiedTable hideWhenEmpty columns', () => {
  const hideable: ColumnDef<CatalogRow, unknown>[] = [
    columns[0],
    { ...columns[1], meta: { hideWhenEmpty: true } },
  ];
  const render2 = (data: CatalogRow[]) =>
    render(
      <UnifiedTable
        data={data}
        columns={hideable}
        enableVirtualization={false}
        getRowId={row => row.id}
        rowMode='dense'
      />
    );

  it('hides a flagged column that no row has a value for', () => {
    render2([{ id: 'a', title: 'Only Title' }]);
    expect(screen.getByRole('columnheader', { name: 'Title' })).toBeVisible();
    expect(
      screen.queryByRole('columnheader', { name: 'Artist' })
    ).not.toBeInTheDocument();
  });

  it('keeps the flagged column once any row has a value', () => {
    render2(RELEASES);
    expect(screen.getByRole('columnheader', { name: 'Artist' })).toBeVisible();
  });

  it('keeps every column on an empty table so the empty state reads as a table', () => {
    render2([]);
    expect(screen.getByRole('columnheader', { name: 'Artist' })).toBeVisible();
  });

  it('applies the dense row mode to the table', () => {
    const { container } = render2(RELEASES);
    expect(
      container.querySelectorAll('[data-table-row-mode="dense"]').length
    ).toBeGreaterThan(0);
  });
});

it.each([RELEASES, []].map(rows => ({ rows })))(
  'keeps content and one semantic header in the same scroll container',
  ({ rows }) => {
    const { container } = render(
      <UnifiedTable
        data={rows}
        columns={columns}
        getRowId={row => row.id}
        emptyState={<p>Empty</p>}
        beforeTable={<p>Growth</p>}
      />
    );
    const table = screen.getByRole('table');
    expect(table.parentElement).toContainElement(screen.getByText('Growth'));
    expect(container.querySelectorAll('thead tr')).toHaveLength(1);
    for (const header of screen.getAllByRole('columnheader'))
      expect(header).toHaveClass('sticky');
  }
);
