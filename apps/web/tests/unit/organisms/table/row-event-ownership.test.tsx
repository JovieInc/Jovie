import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createPortal } from 'react-dom';
import { describe, expect, it, vi } from 'vitest';
import { UnifiedTable } from '@/components/organisms/table/organisms/UnifiedTable';
import { resolveTableNavAction } from '@/components/organisms/table/utils/tableKeyMap';
import type { ColumnDef } from '@/lib/tanstack-table';

const release = { name: 'Example release' };

describe('Table row event ownership', () => {
  it('keeps a nested button’s native keyboard and pointer clicks off the row', async () => {
    const user = userEvent.setup();
    const activateRow = vi.fn();
    const previewRow = vi.fn();
    const toggleSelection = vi.fn();
    const columns: ColumnDef<typeof release>[] = [
      { accessorKey: 'name', header: 'Title' },
      {
        id: 'select',
        header: 'Select',
        cell: () => (
          <button type='button' onClick={toggleSelection}>
            <span>Select release</span>
          </button>
        ),
      },
    ];
    render(
      <UnifiedTable
        data={[release]}
        columns={columns}
        onRowClick={activateRow}
        onRowToggle={previewRow}
        enableVirtualization={false}
      />
    );
    const button = screen.getByRole('button', { name: 'Select release' });
    button.focus();

    await user.keyboard('{Enter} ');
    await user.click(screen.getByText('Select release'));

    expect(toggleSelection).toHaveBeenCalledTimes(3);
    expect(activateRow).not.toHaveBeenCalled();
    expect(previewRow).not.toHaveBeenCalled();

    const row = screen.getByRole('cell', { name: release.name }).closest('tr');
    if (!row) throw new Error('Missing release row');
    row.focus();
    await user.keyboard('{Enter} ');
    expect(activateRow).toHaveBeenCalledExactlyOnceWith(release);
    expect(previewRow).toHaveBeenCalledExactlyOnceWith(release);

    await user.click(screen.getByRole('cell', { name: release.name }));
    fireEvent.click(row, { detail: 0 });
    expect(activateRow).toHaveBeenCalledTimes(3);
  });

  it('does not receive key or click events from a portal rendered by a cell', async () => {
    const user = userEvent.setup();
    const activateRow = vi.fn();
    const previewRow = vi.fn();
    const activatePortal = vi.fn();
    const columns: ColumnDef<typeof release>[] = [
      {
        id: 'portal',
        header: 'Portal',
        cell: () =>
          createPortal(
            <button type='button' onClick={activatePortal}>
              Portal action
            </button>,
            document.body
          ),
      },
    ];
    render(
      <UnifiedTable
        data={[release]}
        columns={columns}
        onRowClick={activateRow}
        onRowToggle={previewRow}
        enableVirtualization={false}
      />
    );
    const button = screen.getByRole('button', { name: 'Portal action' });
    button.focus();
    await user.keyboard('{Enter} ');
    await user.click(button);

    expect(activatePortal).toHaveBeenCalledTimes(3);
    expect(activateRow).not.toHaveBeenCalled();
    expect(previewRow).not.toHaveBeenCalled();
  });
});

describe('Table keymap activation scope', () => {
  it.each([
    '<button><span>Action</span></button>',
    '<a href="#example"><span>Action</span></a>',
    '<input aria-label="Action">',
    '<div role="switch checkbox" tabindex="0"><span>Action</span></div>',
    '<div role="menuitemradio" tabindex="0"><span>Action</span></div>',
  ])('leaves Enter and Space to the nested control: %s', markup => {
    const row = document.createElement('tr');
    const cell = row.insertCell();
    cell.innerHTML = markup;
    const target = cell.querySelector('span') ?? cell.firstElementChild;
    for (const key of ['Enter', ' ', 'Spacebar']) {
      expect(resolveTableNavAction(key, target)).toBeNull();
    }
    expect(resolveTableNavAction('Escape', target)).toBe('close');
  });

  it('preserves row activation and ambient shortcuts outside rows', () => {
    const row = document.createElement('tr');
    const passiveCell = row.insertCell();
    const outsideButton = document.createElement('button');
    expect(resolveTableNavAction('Enter', row)).toBe('activate');
    expect(resolveTableNavAction(' ', row)).toBe('toggle');
    expect(resolveTableNavAction('Enter', passiveCell)).toBe('activate');
    expect(resolveTableNavAction(' ', outsideButton)).toBe('toggle');
    expect(resolveTableNavAction('j', outsideButton)).toBe('next');
  });
});
