import { TooltipProvider } from '@jovie/ui';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import type { EditableContact } from '@/features/dashboard/hooks/useContactsManager';
import { ContactsTable } from '../../../components/features/dashboard/organisms/contacts-table/ContactsTable';

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('@/components/feedback', () => ({
  toast: Object.assign(showToast, { success: vi.fn() }),
}));

const setHeaderActions = vi.fn();
const setTableMeta = vi.fn();

vi.mock('@/contexts/HeaderActionsContext', () => ({
  useSetHeaderActions: () => ({
    setHeaderActions,
  }),
}));

vi.mock('@/contexts/TableMetaContext', () => ({
  useTableMeta: () => ({
    tableMeta: {
      rightPanelWidth: 0,
      toggle: null,
    },
    setTableMeta,
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/app/contacts',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/components/organisms/table', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/components/organisms/table')>();

  return {
    ...actual,
    PAGE_TOOLBAR_META_TEXT_CLASS: 'page-toolbar-meta-text',
    PageToolbar: ({
      start,
      end,
    }: {
      readonly start: ReactNode;
      readonly end?: ReactNode;
    }) => (
      <div data-testid='contacts-toolbar'>
        {start}
        {end}
      </div>
    ),
    convertToCommonDropdownItems: vi.fn(() => []),
    UnifiedTable: ({
      data,
      isRowSelected,
      isLoading,
      onRowClick,
      rowMode,
      leadingBody,
    }: {
      readonly leadingBody?: (columnCount: number) => ReactNode;
      readonly rowMode?: string;
      readonly data: EditableContact[];
      readonly isRowSelected?: (row: EditableContact, index: number) => boolean;
      readonly isLoading?: boolean;
      readonly onRowClick?: (row: EditableContact) => void;
    }) => {
      const firstRowSelected = data[0]
        ? String(isRowSelected?.(data[0], 0) ?? false)
        : 'false';

      return (
        <div
          data-first-row-selected={firstRowSelected}
          data-loading={String(isLoading)}
          data-row-mode={rowMode}
          data-testid='contacts-unified-table'
        >
          {leadingBody && <table>{leadingBody(6)}</table>}
          {data[0] ? (
            <button type='button' onClick={() => onRowClick?.(data[0])}>
              Select first contact
            </button>
          ) : null}
        </div>
      );
    },
  };
});

vi.mock(
  '@/features/dashboard/organisms/contacts-table/ContactDetailSidebar',
  () => ({
    ContactDetailSidebar: ({
      contact,
      isOpen,
    }: {
      readonly contact: EditableContact | null;
      readonly isOpen: boolean;
    }) => (
      <div
        data-contact-id={contact?.id ?? ''}
        data-open={String(isOpen)}
        data-testid='contact-detail-sidebar'
      />
    ),
  })
);

const contacts: EditableContact[] = [
  {
    id: 'contact-1',
    creatorProfileId: 'profile-1',
    role: 'management',
    customLabel: null,
    personName: 'Alex Rivera',
    companyName: 'North Star',
    territories: ['North America'],
    email: 'alex@example.com',
    phone: '+1 555-0101',
    preferredChannel: 'email',
    isActive: true,
    sortOrder: 0,
    isSaving: false,
    isDeleting: false,
    error: null,
    isExpanded: true,
    customTerritory: '',
    isNew: false,
  },
];

function RightPanelOutlet() {
  return <output data-testid='contacts-right-panel'>{useRightPanel()}</output>;
}

function renderContactsTable(props: ComponentProps<typeof ContactsTable>) {
  return render(
    <TooltipProvider>
      <RightPanelProvider>
        <ContactsTable {...props} />
        <RightPanelOutlet />
      </RightPanelProvider>
    </TooltipProvider>
  );
}

describe('ContactsTable', () => {
  it('registers details in the shared right rail instead of mounting them beside the table', async () => {
    renderContactsTable({
      contacts,
      artistName: 'Tim White',
      onUpdate: () => undefined,
      onSave: async () => undefined,
      onDelete: () => undefined,
      profileId: 'profile-1',
      onSaveDraft: vi.fn(),
    });

    await waitFor(() => {
      expect(screen.getByTestId('contact-detail-sidebar')).toHaveAttribute(
        'data-open',
        'false'
      );
    });

    const sidebar = screen.getByTestId('contact-detail-sidebar');
    expect(screen.getByTestId('contacts-table')).not.toContainElement(sidebar);

    expect(screen.getByText('1 contact')).toBeInTheDocument();
    const workspace = within(screen.getByTestId('contacts-toolbar')).getByRole(
      'tablist',
      { name: 'Audience Workspace' }
    );
    expect(
      within(workspace).getByRole('tab', { name: 'Contacts' })
    ).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('contacts-unified-table')).toHaveAttribute(
      'data-first-row-selected',
      'false'
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Select first contact' })
    );

    await waitFor(() => {
      expect(screen.getByTestId('contact-detail-sidebar')).toHaveAttribute(
        'data-open',
        'true'
      );
      expect(screen.getByTestId('contact-detail-sidebar')).toHaveAttribute(
        'data-contact-id',
        'contact-1'
      );
    });
    expect(screen.getByTestId('contacts-unified-table')).toHaveAttribute(
      'data-first-row-selected',
      'true'
    );
    expect(setHeaderActions).not.toHaveBeenCalled();
    expect(setTableMeta).toHaveBeenCalled();
  });

  it('forwards loading state to the table instead of showing a false empty state', () => {
    renderContactsTable({
      contacts: [],
      artistName: 'Tim White',
      isLoading: true,
      onUpdate: () => undefined,
      onSave: async () => undefined,
      onDelete: () => undefined,
      profileId: 'profile-1',
      onSaveDraft: vi.fn(),
    });

    expect(screen.getByTestId('contacts-table')).toBeInTheDocument();
    expect(screen.getByTestId('contacts-unified-table')).toHaveAttribute(
      'data-loading',
      'true'
    );
    expect(screen.getByTestId('contacts-toolbar-count')).toHaveTextContent(
      'Loading contacts'
    );
    // The sentence is for assistive tech only; sighted users get one skeleton.
    expect(screen.getByText('Loading contacts')).toHaveClass('sr-only');
    expect(
      screen.getByTestId('contacts-toolbar-count-skeleton')
    ).toBeInTheDocument();
    expect(screen.queryByText('No Contacts Yet')).not.toBeInTheDocument();
    // Loading and loaded rows share the 44px primary people-row geometry.
    expect(screen.getByTestId('contacts-unified-table')).toHaveAttribute(
      'data-row-mode',
      'list'
    );
  });

  function renderDraftTable(onSaveDraft = vi.fn()) {
    renderContactsTable({
      contacts: [],
      artistName: 'Tim White',
      onUpdate: vi.fn(),
      onSave: vi.fn(),
      onDelete: vi.fn(),
      profileId: crypto.randomUUID(),
      onSaveDraft,
    });
    return {
      add: screen.getByRole('button', { name: 'Add Contact' }),
      onSaveDraft,
    };
  }

  it('focuses one inline Name field and discards empty or cleared drafts without saving', async () => {
    const user = userEvent.setup();
    const { add, onSaveDraft } = renderDraftTable();

    expect(
      screen.getByRole('heading', { name: 'No Contacts Yet' })
    ).toBeVisible();
    await user.click(add);
    const name = screen.getByRole('textbox', { name: 'Name' });
    expect(name).toHaveFocus();
    expect(screen.getByTestId('contacts-toolbar-count')).toHaveTextContent(
      '0 contacts'
    );

    await user.type(name, '  ');
    await user.click(add);
    expect(screen.getByRole('textbox', { name: 'Name' })).toBe(name);
    expect(name).toHaveFocus();
    await user.click(screen.getByTestId('contacts-toolbar-count'));
    expect(
      screen.queryByRole('textbox', { name: 'Name' })
    ).not.toBeInTheDocument();

    await user.click(add);
    const nextName = screen.getByRole('textbox', { name: 'Name' });
    await user.type(nextName, 'Avery');
    await user.clear(nextName);
    await user.click(screen.getByTestId('contacts-toolbar-count'));
    expect(
      screen.queryByRole('textbox', { name: 'Name' })
    ).not.toBeInTheDocument();
    expect(onSaveDraft).not.toHaveBeenCalled();
  });

  it('keeps focus transitions and composition inside the draft and restores all input on Undo', async () => {
    const user = userEvent.setup();
    const { add, onSaveDraft } = renderDraftTable();
    await user.click(add);
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.type(name, '李');
    await user.tab();
    expect(screen.getByRole('textbox', { name: 'Company' })).toHaveFocus();
    await user.tab();
    const email = screen.getByRole('textbox', { name: 'Email' });
    await user.type(email, 'partial');
    fireEvent.keyDown(email, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(email, { key: 'Escape', isComposing: true });
    fireEvent.blur(email, { relatedTarget: null });
    expect(onSaveDraft).not.toHaveBeenCalled();
    expect(email).toHaveValue('partial');

    await user.keyboard('{Escape}');
    expect(add).toHaveFocus();
    expect(
      screen.queryByRole('textbox', { name: 'Name' })
    ).not.toBeInTheDocument();
    const options = showToast.mock.lastCall?.[1];
    await act(() =>
      options.action.onClick({
        currentTarget: document.createElement('button'),
      })
    );
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('李');
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveValue(
      'partial'
    );
  });

  it('retains incomplete input on exit and saves email-only input through the same commit path', async () => {
    const user = userEvent.setup();
    const save = vi.fn().mockResolvedValue(contacts[0]);
    const { add } = renderDraftTable(save);
    await user.click(add);
    const company = screen.getByRole('textbox', { name: 'Company' });
    await user.type(company, 'North Star');
    await user.click(screen.getByTestId('contacts-toolbar-count'));
    expect(
      screen.getByText('Enter a name, email, or phone number')
    ).toBeVisible();
    expect(company).toHaveValue('North Star');
    expect(save).not.toHaveBeenCalled();

    const email = screen.getByRole('textbox', { name: 'Email' });
    await user.type(email, 'not-an-email');
    await user.keyboard('{Enter}');
    expect(screen.getByText('Please enter a valid email')).toBeVisible();
    expect(save).not.toHaveBeenCalled();
    await user.clear(email);
    await user.type(email, 'avery@example.com');
    await user.keyboard('{Enter}');
    expect(save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        personName: null,
        email: 'avery@example.com',
        companyName: 'North Star',
      }),
      expect.any(String)
    );
  });

  it('serializes Enter and row exit, retries with the same key, and retains later edits', async () => {
    const user = userEvent.setup();
    let reject: (error: Error) => void = () => undefined;
    let resolve: (contact: EditableContact) => void = () => undefined;
    const save = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, fail) => {
            reject = fail;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise(done => {
            resolve = done;
          })
      )
      .mockResolvedValue(contacts[0]);
    const { add } = renderDraftTable(save);
    await user.click(add);
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.type(name, 'Avery{Enter}{Enter}');
    await user.keyboard('{Escape}');
    expect(name).toBeVisible();
    await user.click(screen.getByTestId('contacts-toolbar-count'));
    expect(save).toHaveBeenCalledTimes(1);

    await act(() => reject(new Error('offline')));
    expect(name).toHaveValue('Avery');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
    await user.type(name, ' Agent');
    await act(() => resolve(contacts[0]!));
    expect(name).toHaveValue('Avery Agent');
    expect(screen.getByText('New edits are unsaved.')).toBeVisible();
    await user.keyboard('{Enter}');
    expect(save.mock.calls[2]).toEqual([
      expect.objectContaining({
        id: contacts[0]?.id,
        personName: 'Avery Agent',
      }),
    ]);
    expect(
      screen.queryByRole('textbox', { name: 'Name' })
    ).not.toBeInTheDocument();
  });
});
