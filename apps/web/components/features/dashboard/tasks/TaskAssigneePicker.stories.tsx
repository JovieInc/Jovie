import { PlainButton } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { fn } from 'storybook/test';
import type { TaskAssigneeDirectory } from '@/lib/tasks/types';
import { TaskAssigneePicker } from './TaskAssigneePicker';

const directory: TaskAssigneeDirectory = {
  me: {
    userId: 'user-me',
    name: 'Tim White',
    email: 'tim@jov.ie',
    role: 'owner',
    isSelf: true,
  },
  agents: [
    {
      id: 'agent-1',
      name: 'Claude Code',
      kind: 'claude_code',
      roleLabel: 'Engineering',
      status: 'connected',
      webhookUrl: null,
      tokenPrefix: 'agent-1',
      lastSeenAt: null,
    },
  ],
  team: [],
  contacts: [
    {
      id: 'contact-1',
      name: 'Maya Lin',
      email: 'maya@studio.co',
      phone: null,
      companyName: 'Studio Lin',
      roleLabel: 'Graphic Designer',
    },
  ],
};

function Frame({ children }: { readonly children: ReactNode }) {
  const client = new QueryClient();
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const meta = {
  title: 'Features/Dashboard/Tasks/TaskAssigneePicker',
  component: TaskAssigneePicker,
  parameters: { layout: 'centered' },
  args: {
    open: true,
    onOpenChange: fn(),
    onSelect: fn(),
    directory,
    value: { assigneeKind: 'human', assigneeUserId: 'user-me', label: 'Me' },
    trigger: <PlainButton>Assignee</PlainButton>,
  },
  decorators: [
    Story => (
      <Frame>
        <Story />
      </Frame>
    ),
  ],
} satisfies Meta<typeof TaskAssigneePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  args: { directory: { me: null, agents: [], team: [], contacts: [] } },
};

export const LongContent: Story = {
  args: {
    directory: {
      ...directory,
      contacts: [
        {
          id: 'contact-long',
          name: 'Alexandria Montgomery-Castellanos',
          email: 'alex@very-long-studio-name.example',
          phone: null,
          companyName: 'North Atlantic Visual Systems Collective',
          roleLabel: 'Senior Graphic Designer and Art Director',
        },
      ],
    },
  },
};
