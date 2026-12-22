import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { TaskReleasePanelStatus } from './TaskReleasePanel';

/**
 * The panel a task shows before its release is ready. The loaded release is
 * ReleaseSidebar, which has its own stories.
 */
const meta = {
  title: 'Features/Dashboard/Tasks/TaskReleasePanel',
  component: TaskReleasePanelStatus,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='flex h-screen justify-end bg-base'>
        <Story />
      </div>
    ),
  ],
  args: { status: 'loading', onClose: fn() },
} satisfies Meta<typeof TaskReleasePanelStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Also the fallback while the release panel's code downloads. */
export const LoadingRelease: Story = {};

export const ErrorLoadingRelease: Story = {
  args: { status: 'error', onRetry: fn() },
};

/** Offline is a failed load: the person can retry once they reconnect. */
export const OfflineRelease: Story = {
  args: { status: 'error', onRetry: fn() },
};

export const EmptyReleaseNotFound: Story = { args: { status: 'empty' } };

export const RtlErrorLoadingRelease: Story = {
  args: { status: 'error', onRetry: fn() },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
