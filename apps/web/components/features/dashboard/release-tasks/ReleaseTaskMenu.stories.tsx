import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseTaskMenu } from './ReleaseTaskMenu';

const task = {
  id: 'task',
  releaseId: 'release',
  status: 'todo',
  priority: 'medium',
  assigneeType: 'human',
  dueDate: new Date(2030, 3, 4),
} as const;
function trigger(label: string, disabled = false) {
  return (
    <button type='button' dir='auto' className='w-52' disabled={disabled}>
      {label}
    </button>
  );
}
const meta = {
  title: 'Features/Dashboard/Actions/ReleaseTaskMenu',
  component: ReleaseTaskMenu,
  args: { task, children: trigger('Check the stage plot') },
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ReleaseTaskMenu>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};

export const Empty: Story = {
  args: { task: { ...task, dueDate: null, priority: 'none' } },
};

export const ErrorState: Story = {
  args: { children: trigger('Couldn’t save changes') },
};
export const Offline: Story = { args: { children: trigger('Offline', true) } };
const longTitle =
  'Check the stage plot with the lighting crew before rehearsal';
export const LongContent: Story = { args: { children: trigger(longTitle) } };
export const RtlOverflow: Story = {
  args: { children: trigger('مراجعة مخطط الإضاءة والمسرح قبل التدريب') },
};
