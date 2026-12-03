import '@/app/globals.css';
import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomeSetupComplete } from './HomeSetupComplete';

const meta = {
  title: 'Dashboard/Opportunity Inbox/Home Setup Complete',
  component: HomeSetupComplete,
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div className='min-h-screen bg-(--app-shell-content-surface) px-3 py-5'>
      <HomeSetupComplete />
    </div>
  ),
} satisfies Meta<typeof HomeSetupComplete>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desktop: Story = {};

export const Mobile: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};
