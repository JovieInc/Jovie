import '@/app/globals.css';
import '@/styles/system-b-app.css';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomeSetupComplete } from './HomeSetupComplete';

/** Rendered states of the finished-setup home header. */
const meta = {
  title: 'Dashboard/Opportunity Inbox/Home Setup Complete/States',
  component: HomeSetupComplete,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HomeSetupComplete>;

export default meta;
type Story = StoryObj<typeof meta>;

const withShell: Decorator = function WithShell(Story) {
  return (
    <div className='min-h-screen bg-(--app-shell-content-surface) px-3 py-5'>
      <Story />
    </div>
  );
};

const withRtlShell: Decorator = function WithRtlShell(Story) {
  return (
    <div
      dir='rtl'
      lang='ar'
      className='min-h-screen bg-(--app-shell-content-surface) px-3 py-5'
    >
      <Story />
    </div>
  );
};

/** Default: finished setup, nothing about setup on screen. */
export const Default: Story = {
  decorators: [withShell],
};

/** Right-to-left: the same header in an Arabic document. */
export const RtlDocument: Story = {
  decorators: [withRtlShell],
};
