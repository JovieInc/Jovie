import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BillingDashboard } from './BillingDashboard';

const meta = {
  title: 'Organisms/BillingDashboard',
  component: BillingDashboard,
  parameters: {
    layout: 'padded',
    // The preview default is a public profile path, which hides billing toasts.
    nextjs: { appDirectory: true, navigation: { pathname: '/billing' } },
  },
} satisfies Meta<typeof BillingDashboard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
