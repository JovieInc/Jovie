import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { TableContextMenu } from '@/components/organisms/table/molecules/TableContextMenu';

const tableActionMenuMock = vi.fn(
  ({
    children,
    onOpenChange,
    items,
  }: {
    children: ReactNode;
    onOpenChange?: (open: boolean) => void;
    items: Array<{ id: string; label: string }>;
    searchable?: boolean;
    searchPlaceholder?: string;
    searchMode?: 'root' | 'recursive';
  }) => (
    <div>
      <div data-testid='context-items'>
        {items.map(item => item.id).join(',')}
      </div>
      <button type='button' onContextMenu={() => onOpenChange?.(true)}>
        {children}
      </button>
    </div>
  )
);

vi.mock('@/components/atoms/table-action-menu/TableActionMenu', () => ({
  TableActionMenu: (props: {
    children: ReactNode;
    onOpenChange?: (open: boolean) => void;
    items: Array<{ id: string; label: string }>;
  }) => tableActionMenuMock(props),
}));

describe('TableContextMenu', () => {
  it('defers getItems until the menu opens', () => {
    const getItems = vi.fn(() => [
      {
        id: 'edit',
        label: 'Edit',
        onClick: vi.fn(),
      },
    ]);

    render(
      <TableContextMenu getItems={getItems}>
        <div>Row</div>
      </TableContextMenu>
    );

    expect(getItems).not.toHaveBeenCalled();
    expect(screen.getByTestId('context-items')).toBeEmptyDOMElement();

    fireEvent.contextMenu(screen.getByText('Row'));

    expect(getItems).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('context-items')).toHaveTextContent('edit');
  });

  it('still supports eager items for existing call sites', () => {
    render(
      <TableContextMenu
        items={[
          {
            id: 'copy',
            label: 'Copy',
            onClick: vi.fn(),
          },
        ]}
      >
        <div>Row</div>
      </TableContextMenu>
    );

    expect(screen.getByTestId('context-items')).toHaveTextContent('copy');
  });

  it('forwards recursive search configuration to the shared action menu', () => {
    render(
      <TableContextMenu
        searchable
        searchPlaceholder='Search actions'
        searchMode='recursive'
        items={[
          {
            id: 'copy',
            label: 'Copy',
            onClick: vi.fn(),
          },
        ]}
      >
        <div>Searchable Row</div>
      </TableContextMenu>
    );

    expect(tableActionMenuMock).toHaveBeenCalledWith(
      expect.objectContaining({
        searchable: true,
        searchPlaceholder: 'Search actions',
        searchMode: 'recursive',
      })
    );
  });

  it('supports async getItems resolution', async () => {
    const getItems = vi.fn(
      async () =>
        [
          {
            id: 'delete',
            label: 'Delete',
            onClick: vi.fn(),
          },
        ] as const
    );

    render(
      <TableContextMenu getItems={getItems}>
        <div>Async Row</div>
      </TableContextMenu>
    );

    fireEvent.contextMenu(screen.getByText('Async Row'));

    expect(screen.getByTestId('context-items')).toHaveTextContent('loading');

    await waitFor(() => {
      expect(screen.getByTestId('context-items')).toHaveTextContent('delete');
    });
  });
});
