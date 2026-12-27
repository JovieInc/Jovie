import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { TableActionMenu } from '@/components/atoms/table-action-menu/TableActionMenu';
import { convertContextMenuItems } from '@/components/organisms/table/molecules/TableContextMenu';
import type { EditableContact } from '@/features/dashboard/hooks/useContactsManager';
import { buildContactActions } from './contact-actions';

const contact: EditableContact = {
  id: 'contact-1',
  creatorProfileId: 'profile-1',
  role: 'management',
  customLabel: null,
  personName: 'Jamie Rivera',
  companyName: null,
  territories: [],
  email: 'jamie@example.com',
  phone: '+1 555-0100',
  preferredChannel: 'email',
  isActive: true,
  sortOrder: 0,
};

function ContactActions({ detail }: Readonly<{ detail: EditableContact }>) {
  const items = buildContactActions(detail, { onEdit: fn(), onDelete: fn() });
  return <TableActionMenu items={convertContextMenuItems(items)} />;
}
const meta = {
  title: 'Dashboard/Organisms/ContactsTable/contact-actions',
  component: ContactActions,
  args: { detail: contact },
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ContactActions>;
export default meta;
type Story = StoryObj<typeof meta>;
export const WithEmailAndPhone: Story = {};
export const NoContactMethods: Story = {
  args: { detail: { ...contact, email: null, phone: null } },
};
