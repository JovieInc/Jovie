import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fn } from 'storybook/test';
import { TaskAssigneeCreateModes } from './TaskAssigneeCreateModes';

const meta = {
  title: 'Features/Dashboard/Tasks/TaskAssigneeCreateModes',
  component: TaskAssigneeCreateModes,
  parameters: { layout: 'centered' },
  args: {
    submode: 'add-person',
    setSubmode: fn(),
    onSelect: fn(),
    onOpenChange: fn(),
  },
  decorators: [
    Story => (
      <QueryClientProvider client={new QueryClient()}>
        <div className='w-72 rounded-lg border border-subtle bg-surface-1 p-1'>
          <Story />
        </div>
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof TaskAssigneeCreateModes>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = { args: { submode: 'list' } };

export const Partial: Story = { args: { submode: 'add-agent' } };
