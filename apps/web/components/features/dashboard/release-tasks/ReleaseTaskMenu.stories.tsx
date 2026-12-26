import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReleaseTaskView } from '@/lib/release-tasks/types';
import { ReleaseTaskMenu } from './ReleaseTaskMenu';

const task: ReleaseTaskView = {
  id: 'task-story',
  releaseId: 'release-story',
  creatorProfileId: 'profile-story',
  templateItemId: 'template-story',
  title: 'Check the stage plot',
  description: null,
  explainerText: null,
  learnMoreUrl: null,
  videoUrl: null,
  category: 'Marketing',
  status: 'todo',
  priority: 'medium',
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
  title: 'Features/Dashboard/Actions/ReleaseTaskMenu',
  component: ReleaseTaskMenu,
  args: { task, children: <button type='button'>Check the stage plot</button> },
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ReleaseTaskMenu>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};

export const Empty: Story = {
  args: { task: { ...task, dueDate: null, priority: 'none' } },
};
export const ErrorState: Story = {
  args: {
    children: (
      <button type='button'>
        {task.title}
        <span role='alert'>Couldn’t save changes</span>
      </button>
    ),
  },
};
export const Offline: Story = {
  args: {
    children: (
      <button type='button' disabled>
        {task.title} (Offline)
      </button>
    ),
  },
};
const longTitle =
  'Check the stage plot with the lighting crew before the afternoon rehearsal';
export const LongContent: Story = {
  args: {
    task: { ...task, title: longTitle },
    children: (
      <button className='w-52' type='button'>
        {longTitle}
      </button>
    ),
  },
};
export const RtlOverflow: Story = {
  ...LongContent,
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
