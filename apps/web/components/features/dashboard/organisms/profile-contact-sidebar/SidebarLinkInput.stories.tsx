import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SidebarLinkInput } from './SidebarLinkInput';

const meta = {
  title: 'Features/Dashboard/Organisms/ProfileContactSidebar/SidebarLinkInput',
  component: SidebarLinkInput,
  parameters: {
    layout: 'centered',
    jovie: {
      uncoveredProps: [
        'categoryFilter',
        'existingPlatforms',
        'onAdd',
        'onCancel',
      ],
    },
  },
} satisfies Meta<typeof SidebarLinkInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default = {
  args: {
    categoryFilter: 'social',
    existingPlatforms: [],
    onAdd: () => {},
    onCancel: () => {},
  },
} satisfies Story;

export const Partial: Story = {
  args: { ...Default.args, onSaveLink: async () => {} },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByLabelText('Add Link'));
    await userEvent.paste('https://tickets.example\nnot an address');
    await canvas.findByLabelText('Link name 1');
  },
};
