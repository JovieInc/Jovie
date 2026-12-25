import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  ShellReleaseDateText,
  ShellReleaseStatusCell,
} from './ShellReleaseRowCells';

const meta = {
  title: 'Dashboard/Releases/ShellReleaseStatusCell',
  component: ShellReleaseStatusCell,
  args: { status: 'live' },
} satisfies Meta<typeof ShellReleaseStatusCell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Live: Story = {};

export const Scheduled: Story = { args: { status: 'scheduled' } };

export const Draft: Story = { args: { status: 'draft' } };

export const DateText: Story = {
  render: () => (
    <div className='flex flex-col gap-2'>
      <ShellReleaseDateText tone='past' label='3y ago' />
      <ShellReleaseDateText tone='soon' label='Drops in 4 days' />
    </div>
  ),
};
