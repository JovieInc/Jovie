import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AdminContactStageMark } from './AdminContactStageMark';

const meta: Meta<typeof AdminContactStageMark> = {
  title: 'Admin/Tables/Contacts/Shared',
  component: AdminContactStageMark,
};

export default meta;
type Story = StoryObj<typeof meta>;

export const PayingStageBadge: Story = {
  args: { stage: 'paying' },
};
