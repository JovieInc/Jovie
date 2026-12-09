import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AdminContactStageBadge } from './admin-contact-table-shared';

const meta: Meta<typeof AdminContactStageBadge> = {
  title: 'Admin/Tables/Contacts/ColumnHelpers',
  component: AdminContactStageBadge,
};

export default meta;
type Story = StoryObj<typeof meta>;

export const SuggestedStageBadge: Story = {
  args: { stage: 'suggested' },
};
