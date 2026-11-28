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
import { ContactsTableLoadingShell } from './ContactsTableLoadingShell';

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
    cols: [...(table?.querySelectorAll('col') ?? [])].map(col =>
      col.getAttribute('style')
    ),
  };
}

describe('ContactsTableLoadingShell', () => {
  it('paints the contacts toolbar and the real column headers over skeleton rows', async () => {
    const { container } = render(<ContactsTableLoadingShell />);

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
    // The same 20 dense rows ContactsTable shows while its query loads.
    expect(
      container.querySelector('table')?.getAttribute('data-table-row-mode')
    ).toBe('dense');
    await expectNoA11yViolations(container);
  });

  it('matches the table ContactsTable paints while its query loads', () => {
    const shell = render(<ContactsTableLoadingShell />);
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
            onAddContact={() => {}}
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
