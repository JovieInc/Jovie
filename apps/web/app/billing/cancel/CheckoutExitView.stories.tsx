import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { CheckoutExitView } from './CheckoutExitView';

const meta = {
  title: 'Billing/CheckoutExitView',
  component: CheckoutExitView,
  parameters: {
    layout: 'fullscreen',
    nextjs: { appDirectory: true, navigation: { pathname: '/billing/cancel' } },
  },
} satisfies Meta<typeof CheckoutExitView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Unknown: Story = {
  args: { status: 'unknown' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/can’t confirm your payment/)).toBeVisible();
    await expect(canvas.queryByText('Try again')).not.toBeInTheDocument();
    await expect(
      canvas.getByRole('link', { name: 'Check billing' })
    ).toHaveAttribute('href', '/billing');
  },
};
export const Paid: Story = {
  args: { status: 'paid' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Payment received')).toBeVisible();
    await expect(canvas.queryByText('Try again')).not.toBeInTheDocument();
  },
};
export const Expired: Story = {
  args: { status: 'expired' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/weren’t charged/)).toBeVisible();
    await expect(canvas.getByText('Try again')).toBeVisible();
  },
};
