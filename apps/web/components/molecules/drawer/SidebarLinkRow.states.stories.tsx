import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AtSign } from 'lucide-react';
import { fn } from 'storybook/test';
import { SidebarLinkRow } from './SidebarLinkRow';

/**
 * The error state of a link row: the stored link no longer resolves, so the
 * copy and open actions are disabled and the row reads as unavailable.
 */
const meta = {
  title: 'Molecules/Drawer/SidebarLinkRow/States',
  component: SidebarLinkRow,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-72 bg-surface-1 p-2'>
        <Story />
      </div>
    ),
  ],
  args: {
    icon: <AtSign className='h-4 w-4' />,
    label: 'Instagram',
    isEditable: true,
    onRemove: fn(),
  },
} satisfies Meta<typeof SidebarLinkRow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Error: the saved URL is empty, so the row cannot be copied or opened. */
export const ErrorUnavailableLink: Story = {
  args: {
    url: '',
    badge: 'Unavailable',
  },
};
