'use client';

// @coverage-via apps/web/tests/unit/dashboard/ContactsTable.test.tsx

import { Button } from '@jovie/ui';
import { Plus } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState } from '@/components/molecules/EmptyState';
import {
  convertToCommonDropdownItems,
  PAGE_TOOLBAR_META_TEXT_CLASS,
  PageToolbar,
  UnifiedTable,
} from '@/components/organisms/table';
import { useTableMeta } from '@/contexts/TableMetaContext';
import { DrawerToggleButton } from '@/features/dashboard/atoms/DrawerToggleButton';
import type { EditableContact } from '@/features/dashboard/hooks/useContactsManager';
import { AudienceWorkspaceSwitch } from '@/features/dashboard/molecules/AudienceWorkspaceSwitch';
import { useRegisterRightPanel } from '@/hooks/useRegisterRightPanel';
import { SIDEBAR_WIDTH, TABLE_MIN_WIDTHS } from '@/lib/constants/layout';
import { cn } from '@/lib/utils';
import type { DashboardContact, DashboardContactInput } from '@/types/contacts';
import { ContactDetailSidebar } from './ContactDetailSidebar';
import { ContactDraftRow } from './ContactDraftRow';
import { createContactColumns } from './columns';
import { buildContactActions } from './contact-actions';
import { CONTACTS_SKELETON_COLUMN_CONFIG } from './skeleton-config';
import { useContactDraft } from './useContactDraft';

type SaveDraft = (
  input: DashboardContactInput,
  creationId?: string
) => Promise<DashboardContact>;

interface ContactsTableProps {
  readonly contacts: EditableContact[];
  readonly artistName: string;
  readonly isLoading?: boolean;
  readonly onUpdate: (id: string, updates: Partial<EditableContact>) => void;
  readonly onSave: (contact: EditableContact) => Promise<string | undefined>;
  readonly onDelete: (contact: EditableContact) => void;
  readonly profileId: string;
  readonly onSaveDraft: SaveDraft;
  readonly onAddContact?: () => void;
}

export const ContactsTable = memo(function ContactsTable({
  contacts,
  artistName,
  isLoading = false,
  onUpdate,
  onSave,
  onDelete,
  profileId,
  onSaveDraft,
  onAddContact,
}: ContactsTableProps) {
  const [selectedContactId, setSelectedContactId] = useState<string | null>(
    null
  );

  // Derive selectedContact from contacts array to stay in sync after saves
  const selectedContact = useMemo(
    () => contacts.find(c => c.id === selectedContactId) ?? null,
    [contacts, selectedContactId]
  );

  const addButton = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const focusName = useCallback(() => {
    nameInput.current?.focus({ preventScroll: true });
    nameInput.current?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest',
    });
  }, []);
  const focusAdd = useCallback(() => addButton.current?.focus(), []);
  const { draft, start, update, cancel, commit } = useContactDraft(
    profileId,
    contacts.length,
    onSaveDraft,
    setSelectedContactId,
    focusAdd
  );

  function handleAddContact() {
    if (draft && nameInput.current) {
      focusName();
    } else {
      start();
    }
  }

  const isSidebarOpen = Boolean(selectedContact);

  // Connect to tableMeta for drawer toggle button
  const { setTableMeta } = useTableMeta();

  // Use ref to avoid infinite loop - contacts array reference changes each render
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;

  useEffect(() => {
    // Toggle function: close if open, open first contact if closed
    const toggle = () => {
      if (selectedContactId) {
        setSelectedContactId(null);
      } else if (contactsRef.current.length > 0) {
        setSelectedContactId(contactsRef.current[0].id);
      }
    };

    setTableMeta({
      rowCount: contacts.length,
      toggle: contacts.length > 0 ? toggle : null,
      rightPanelWidth: isSidebarOpen ? SIDEBAR_WIDTH : 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setTableMeta is a stable context setter
  }, [selectedContactId, contacts.length, isSidebarOpen]);

  const columns = useMemo(
    () =>
      createContactColumns({
        onDelete,
      }),
    [onDelete]
  );

  const handleRowClick = useCallback((contact: EditableContact) => {
    setSelectedContactId(contact.id);
  }, []);

  const getContextMenuItems = useCallback(
    (contact: EditableContact) =>
      buildContactActions(contact, {
        onDelete,
      }),
    [onDelete]
  );

  const handleClose = useCallback(() => {
    setSelectedContactId(null);
  }, []);

  const handleUpdate = useCallback(
    (updates: Partial<EditableContact>) => {
      if (!selectedContactId) return;
      onUpdate(selectedContactId, updates);
    },
    [selectedContactId, onUpdate]
  );

  const handleSave = useCallback(async () => {
    if (!selectedContact) return;
    const savedId = await onSave(selectedContact);
    // Update selection if the contact ID changed (temp → persisted)
    if (savedId && savedId !== selectedContact.id) {
      setSelectedContactId(savedId);
    }
  }, [selectedContact, onSave]);

  const handleDelete = useCallback(() => {
    if (!selectedContact) return;
    onDelete(selectedContact);
  }, [selectedContact, onDelete]);

  const sidebarPanel = useMemo(
    () => (
      <ContactDetailSidebar
        contact={selectedContact}
        isOpen={isSidebarOpen}
        onClose={handleClose}
        onUpdate={handleUpdate}
        onSave={handleSave}
        onDelete={handleDelete}
        contextMenuItems={
          selectedContact
            ? convertToCommonDropdownItems(getContextMenuItems(selectedContact))
            : undefined
        }
      />
    ),
    [
      getContextMenuItems,
      handleClose,
      handleDelete,
      handleSave,
      handleUpdate,
      isSidebarOpen,
      selectedContact,
    ]
  );

  // The shell owns desktop rail allocation, so Contacts registers its detail
  // surface there instead of mounting a route-local sibling beside the table.
  // RightDrawer preserves the existing mobile sheet behavior.
  useRegisterRightPanel(sidebarPanel);

  // Arrow keys update sidebar when it's already open
  const handleFocusedRowChange = useCallback(
    (index: number) => {
      if (selectedContactId && contacts[index]) {
        setSelectedContactId(contacts[index].id);
      }
    },
    [selectedContactId, contacts]
  );

  const isEmpty = !isLoading && contacts.length === 0 && !draft;

  return (
    <div className='flex h-full min-h-0 flex-row' data-testid='contacts-table'>
      {/* Main content area */}
      <div className='flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden'>
        <p className='sr-only'>
          Manage bookings, management, and press contacts for {artistName}
        </p>

        <PageToolbar
          start={
            <>
              <AudienceWorkspaceSwitch value='contacts' />
              <span
                className={cn(PAGE_TOOLBAR_META_TEXT_CLASS, 'ml-2 shrink-0')}
                data-testid='contacts-toolbar-count'
              >
                {isLoading && contacts.length === 0 ? (
                  // One loading signal: the rows already show skeletons, so the
                  // count slot holds a quiet placeholder, not a sentence.
                  <>
                    <span className='sr-only'>Loading contacts</span>
                    <span
                      aria-hidden='true'
                      data-testid='contacts-toolbar-count-skeleton'
                      className='inline-block h-3 w-16 animate-pulse rounded-sm bg-surface-1 align-middle motion-reduce:animate-none'
                    />
                  </>
                ) : (
                  `${contacts.length} ${
                    contacts.length === 1 ? 'contact' : 'contacts'
                  }`
                )}
              </span>
            </>
          }
          end={
            <>
              {selectedContact ? (
                <DrawerToggleButton
                  ariaLabel='Toggle contact details'
                  label='Details'
                  tooltipLabel='Details'
                />
              ) : null}
              <Button
                ref={addButton}
                type='button'
                size='sm'
                disabled={isLoading && !onAddContact}
                onClick={onAddContact ?? handleAddContact}
              >
                <Plus className='h-3.5 w-3.5' aria-hidden='true' />
                Add Contact
              </Button>
            </>
          }
        />

        {/* Scrollable content area */}
        <div className='flex min-h-0 flex-1 overflow-auto'>
          {isEmpty ? (
            <EmptyState
              heading='No Contacts Yet'
              description='Add bookings, management, and press contacts.'
              presentation='workspace'
              className='min-h-full'
            />
          ) : (
            <UnifiedTable
              leadingBody={
                draft
                  ? columnCount => (
                      <ContactDraftRow
                        key={draft.key}
                        columnCount={columnCount}
                        draft={draft}
                        addButton={addButton}
                        nameInput={nameInput}
                        focusName={focusName}
                        onUpdate={update}
                        onCancel={() => cancel(focusName)}
                        onCommit={commit}
                      />
                    )
                  : undefined
              }
              data={contacts}
              columns={columns}
              isLoading={isLoading}
              rowMode='list'
              skeletonColumnConfig={CONTACTS_SKELETON_COLUMN_CONFIG}
              getRowId={contact => contact.id}
              minWidth={`${TABLE_MIN_WIDTHS.MEDIUM}px`}
              className='text-app'
              isRowSelected={contact => selectedContactId === contact.id}
              onRowClick={handleRowClick}
              onFocusedRowChange={handleFocusedRowChange}
              getContextMenuItems={getContextMenuItems}
            />
          )}
        </div>
      </div>
    </div>
  );
});
