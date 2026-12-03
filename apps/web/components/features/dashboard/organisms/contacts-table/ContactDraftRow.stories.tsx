import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useRef, useState } from 'react';
import { fn } from 'storybook/test';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { TableMetaProvider } from '@/contexts/TableMetaContext';
import type { EditableContact } from '@/features/dashboard/hooks/useContactsManager';
import { ContactDraftRow } from './ContactDraftRow';
import { ContactsTable } from './ContactsTable';

const meta: Meta<typeof ContactDraftRow> = {
  component: ContactDraftRow,
  decorators: [
    Story => (
      <HeaderActionsProvider>
        <RightPanelProvider>
          <TableMetaProvider>
            <Story />
          </TableMetaProvider>
        </RightPanelProvider>
      </HeaderActionsProvider>
    ),
  ],
  parameters: { layout: 'fullscreen' },
  args: {
    columnCount: 1,
    draft: {
      key: 'storybook-draft',
      input: {
        profileId: 'storybook-contact',
        role: 'bookings',
        territories: [],
        personName: 'Avery',
        companyName: '',
        email: '',
        phone: '',
      },
    },
    addButton: { current: null },
    nameInput: { current: null },
    focusName: fn(),
    onUpdate: fn(),
    onCancel: fn(),
    onCommit: fn(async () => undefined),
  },
  title: 'Dashboard/Contacts/ContactDraftRow',
};
export default meta;
type Story = StoryObj<typeof meta>;

export const DraftFields: Story = {
  render: args => (
    <table className='w-full'>
      <caption className='sr-only'>Draft contact fields</caption>
      <ContactDraftRow {...args} />
    </table>
  ),
};

export const InlineDraft: Story = {
  parameters: {
    nextjs: { appDirectory: true, navigation: { pathname: '/app/contacts' } },
  },
  render: function InlineDraftStory() {
    const [contacts, setContacts] = useState<EditableContact[]>([]);
    const failFirstSave = useRef(true);
    return (
      <div className='h-screen bg-(--app-shell-content-surface)'>
        <ContactsTable
          artistName='Tim White'
          onUpdate={fn()}
          onSave={fn(async () => undefined)}
          onDelete={fn()}
          profileId='storybook-inline-contact-drafts'
          contacts={contacts}
          onSaveDraft={async (input, creationId) => {
            if (failFirstSave.current) {
              failFirstSave.current = false;
              throw new Error('Simulated network failure');
            }
            const contact: EditableContact = {
              id: input.id ?? creationId ?? crypto.randomUUID(),
              creatorProfileId: input.profileId,
              role: input.role,
              customLabel: input.customLabel ?? null,
              personName: input.personName ?? null,
              companyName: input.companyName ?? null,
              email: input.email ?? null,
              phone: input.phone ?? null,
              preferredChannel: input.preferredChannel ?? null,
              territories: input.territories,
              isActive: true,
              sortOrder: input.sortOrder ?? 0,
              isExpanded: false,
              isSaving: false,
              isDeleting: false,
              isNew: false,
              error: null,
              customTerritory: '',
            };
            setContacts(current => [
              ...current.filter(item => item.id !== contact.id),
              contact,
            ]);
            return contact;
          }}
        />
      </div>
    );
  },
};
