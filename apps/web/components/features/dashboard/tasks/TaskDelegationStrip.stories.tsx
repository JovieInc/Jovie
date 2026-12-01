import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import type { TaskView } from '@/lib/tasks/types';
import { TaskDelegationStrip } from './TaskDelegationStrip';

const task: TaskView = {
  id: 'task-1',
  taskNumber: 12,
  creatorProfileId: 'profile-1',
  title: 'Upload the final master',
  description: 'Send the approved master to the distributor.',
  status: 'in_progress',
  priority: 'high',
  assigneeKind: 'agent',
  assigneeUserId: null,
  assigneeAgentId: 'agent-1',
  assigneeName: 'Claude Code',
  assigneeRole: 'Engineering',
  assigneeAgentKind: 'claude_code',
  assigneeAgentConnectionStatus: 'connected',
  agentType: null,
  agentStatus: 'awaiting_review',
  agentInput: null,
  agentOutput: {
    summary: 'Preview is ready on mobile and desktop.',
    deliverableUrl: 'https://preview.jov.ie/master',
  },
  agentError: null,
  releaseId: 'release-1',
  releaseTitle: 'QA Release',
  parentTaskId: null,
  category: 'distribution',
  dueAt: new Date('2026-12-12T00:00:00.000Z'),
  scheduledFor: null,
  startedAt: null,
  completedAt: null,
  position: 0,
  sourceTemplateId: null,
  metadata: null,
  mutationVersion: 3,
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
  updatedAt: new Date('2026-12-01T00:00:00.000Z'),
};

const meta = {
  title: 'Features/Dashboard/Tasks/TaskDelegationStrip',
  component: TaskDelegationStrip,
  parameters: { layout: 'padded' },
  args: {
    task,
    onRunWithJovie: fn(),
    onApproveAgentWork: fn(),
    onRequestAgentChanges: fn(),
    onTakeOver: fn(),
  },
} satisfies Meta<typeof TaskDelegationStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  args: { task: { ...task, assigneeKind: 'human', agentOutput: null } },
};

export const Partial: Story = {
  args: {
    task: { ...task, assigneeKind: 'jovie', agentStatus: 'drafting' },
  },
};

export const LongContent: Story = {
  args: {
    task: {
      ...task,
      assigneeKind: 'contact',
      assigneeName: 'Alexandria Montgomery-Castellanos',
      assigneeRole: 'Senior Graphic Designer and Art Director',
      description:
        'A long brief that has to stay readable when the handoff is copied into email for a collaborator who is not in the workspace.',
    },
    resolvedEmail: 'alex@very-long-studio-name.example',
    resolvedRoleLabel: 'Senior Graphic Designer and Art Director',
  },
};
