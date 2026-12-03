import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

let releaseChunk: () => void = () => {};
const chunkReady = new Promise<void>(resolve => {
  releaseChunk = resolve;
});

// Hold the deferred table chunk so the loading frame can be inspected.
vi.mock('@/features/dashboard/organisms/ContactsManager', async () => {
  await chunkReady;
  return {
    ContactsManager: () => <div data-testid='contacts-table'>Contacts</div>,
  };
});

vi.mock('@/lib/queries', () => ({
  useContactsQuery: () => ({
    data: undefined,
    isError: false,
    isLoading: true,
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/app/contacts',
  useSearchParams: () => new URLSearchParams(),
}));

import { TooltipProvider } from '@jovie/ui';
import { ContactsPageClient } from '@/app/app/(shell)/contacts/ContactsPageClient';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { ContactsTable } from './ContactsTable';
import { ContactsTableSkeleton } from './ContactsTableSkeleton';

vi.mock('@/contexts/TableMetaContext', () => ({
  useTableMeta: () => ({
    tableMeta: { rightPanelWidth: 0, toggle: null },
    setTableMeta: () => {},
  }),
}));

/** What decides where rows and headers land, without per-render ids. */
function tableGeometry(root: HTMLElement) {
  const table = root.querySelector('table');
  return {
    style: table?.getAttribute('style'),
    rowMode: table?.getAttribute('data-table-row-mode'),
    className: table?.className,
    headers: [...(table?.querySelectorAll('thead th') ?? [])].map(
      th => `${th.textContent}|${th.getAttribute('style') ?? ''}`
    ),
    rows: table?.querySelectorAll('tbody tr').length,
    rowGeometry: [...(table?.querySelectorAll('tbody tr') ?? [])].map(row => ({
      className: row.className,
      height: (row as HTMLElement).style.height,
    })),
    cols: [...(table?.querySelectorAll('col') ?? [])].map(col =>
      col.getAttribute('style')
    ),
  };
}

describe('ContactsTableSkeleton', () => {
  it('paints the contacts toolbar and the real column headers over skeleton rows', async () => {
    const { container } = render(<ContactsTableSkeleton />);

    const shell = screen.getByTestId('contacts-table-loading');
    expect(shell).toHaveAttribute('aria-busy', 'true');
    expect(
      within(shell).getByRole('tab', { name: 'Contacts' })
    ).toHaveAttribute('aria-selected', 'true');
    expect(within(shell).getByText('Loading contacts')).toBeInTheDocument();
    for (const header of ['Name', 'Role', 'Territories', 'Email', 'Phone']) {
      expect(
        within(shell).getByRole('columnheader', { name: new RegExp(header) })
      ).toBeInTheDocument();
    }
    const table = container.querySelector('table');
    expect(table).toHaveAttribute('data-table-row-mode', 'list');
    expect(table?.style.getPropertyValue('--table-row-height')).toBe('44px');
    const rows = table?.querySelectorAll('tbody tr') ?? [];
    expect(rows).toHaveLength(20);
    for (const row of rows) {
      expect(row).toHaveClass('system-b-table-row-height');
      expect(row).toHaveStyle({ height: '44px' });
    }
    await expectNoA11yViolations(container);
  });

  it('matches the table ContactsTable paints while its query loads', () => {
    const shell = render(<ContactsTableSkeleton />);
    const shellGeometry = tableGeometry(shell.container);
    shell.unmount();

    const table = render(
      <TooltipProvider>
        <RightPanelProvider>
          <ContactsTable
            contacts={[]}
            artistName='A'
            isLoading
            onUpdate={() => {}}
            onSave={async () => undefined}
            onDelete={() => {}}
            profileId='profile-1'
            onSaveDraft={vi.fn()}
          />
        </RightPanelProvider>
      </TooltipProvider>
    );

    expect(shellGeometry.rows).toBeGreaterThan(0);
    expect(shellGeometry).toEqual(tableGeometry(table.container));
  });

  it('holds the page until the deferred table chunk mounts, then gives way', async () => {
    render(
      <ContactsPageClient profileId='p1' artistName='A' artistHandle='a' />
    );

    expect(screen.getByTestId('contacts-table-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('contacts-table')).not.toBeInTheDocument();

    await act(async () => {
      releaseChunk();
      await chunkReady;
    });

    expect(await screen.findByTestId('contacts-table')).toBeInTheDocument();
    expect(
      screen.queryByTestId('contacts-table-loading')
    ).not.toBeInTheDocument();
  });
});
