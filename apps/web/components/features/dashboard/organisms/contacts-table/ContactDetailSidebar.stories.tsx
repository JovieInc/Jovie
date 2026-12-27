import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { peopleRailFixture } from '@/tests/fixtures/people-rail-fixtures';
import { ContactDetailSidebar } from './ContactDetailSidebar';

const { contact } = peopleRailFixture('full');

const meta = {
  title: 'Features/Dashboard/Contacts/ContactDetailSidebar',
  component: ContactDetailSidebar,
  args: {
    contact,
    isOpen: true,
    onClose: fn(),
    onUpdate: fn(),
    onSave: fn(),
    onDelete: fn(),
  },
} satisfies Meta<typeof ContactDetailSidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Selected: Story = {};

export const Empty: Story = {
  args: {
    contact: null,
  },
};

export const BrandNew: Story = {
  args: { contact: peopleRailFixture('new').contact },
};
export const LongName: Story = {
  args: { contact: peopleRailFixture('long').contact },
};
