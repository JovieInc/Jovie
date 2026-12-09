import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { DEFAULT_RELEASE_TASK_TEMPLATE } from '@/lib/release-tasks/default-template';
import type { ReleaseTaskView } from '@/lib/release-tasks/types';
import { ReleaseTaskCompactRow } from './ReleaseTaskCompactRow';
import { ReleaseTaskRow } from './ReleaseTaskRow';

const task: ReleaseTaskView = {
  id: 'task-story',
  releaseId: 'release-story',
  creatorProfileId: 'profile-story',
  templateItemId: 'template-story',
  title: 'Pitch playlist editors',
  description: null,
  explainerText: 'Share the release with curators who fit the track.',
  learnMoreUrl: '/releases/release-story',
  videoUrl: null,
  category: 'Marketing',
  status: 'todo',
  priority: 'high',
  position: 1,
  assigneeType: 'human',
  assigneeUserId: null,
  aiWorkflowId: null,
  dueDaysOffset: 3,
  dueDate: new Date('2026-09-10T00:00:00.000Z'),
  completedAt: null,
  metadata: null,
  createdAt: new Date('2026-09-01T00:00:00.000Z'),
  updatedAt: new Date('2026-09-01T00:00:00.000Z'),
};

const meta = {
  title: 'Features/Dashboard/Release Tasks/ReleaseTaskRow',
  component: ReleaseTaskRow,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-96 rounded-lg border border-subtle bg-surface-1 p-2'>
        <Story />
      </div>
    ),
  ],
  args: {
    task,
    onToggle: fn(),
  },
} satisfies Meta<typeof ReleaseTaskRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Todo: Story = {};

const faceApprovalItem = DEFAULT_RELEASE_TASK_TEMPLATE.find(
  item => item.title === 'Review face approvals for release visuals'
);

if (!faceApprovalItem?.explainerText) {
  throw new Error('The release checklist is missing face approval guidance');
}

export const FaceApprovalReview: Story = {
  args: {
    task: {
      ...task,
      title: faceApprovalItem.title,
      description: faceApprovalItem.description ?? null,
      category: faceApprovalItem.category,
      assigneeType: faceApprovalItem.assigneeType,
      priority: faceApprovalItem.priority,
      dueDaysOffset: faceApprovalItem.dueDaysOffset,
      dueDate: null,
      explainerText: faceApprovalItem.explainerText,
      learnMoreUrl: faceApprovalItem.learnMoreUrl ?? null,
    },
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(args.task.title)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Task Info' }));
    await expect(
      await within(canvasElement.ownerDocument.body).findByText(
        args.task.explainerText ?? ''
      )
    ).toBeVisible();
  },
};

export const Done: Story = {
  args: {
    task: {
      ...task,
      status: 'done',
      completedAt: new Date('2026-09-08T00:00:00.000Z'),
    },
  },
};

export const Compact: Story = {
  render: args => (
    <ReleaseTaskCompactRow
      task={args.task}
      onNavigate={fn()}
      onToggle={args.onToggle}
    />
  ),
};

/** A long title truncates; the due, assignee and priority columns hold. */
export const LongContentTitle: Story = {
  args: {
    task: {
      ...task,
      title:
        'Pitch the deluxe edition to every editorial playlist curator who featured the lead single, with the new artwork, the press release and the live session clips attached',
      priority: 'urgent',
    },
  },
};

export const RtlTask: Story = {
  args: {
    task: {
      ...task,
      title: 'التواصل مع محرري قوائم التشغيل',
      assigneeType: 'ai_workflow',
    },
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
