import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { expect, within } from 'storybook/test';
import { STORY_PREVIEW } from '@/components/organisms/billing/upgrade-story-fixtures';
import { CheckoutSuccessClient } from './CheckoutSuccessClient';

/**
 * The screen after paying as a buyer reaches it without a checkout session
 * (direct navigation). Every other state is drawn by UpgradeConfirmation's
 * stories; this container only maps the checkout session onto them.
 */
const meta = {
  title: 'Billing/CheckoutSuccessClient',
  component: CheckoutSuccessClient,
  parameters: { layout: 'fullscreen' },
  args: { preview: STORY_PREVIEW, nextStep: null },
} satisfies Meta<typeof CheckoutSuccessClient>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ErrorNoCheckoutSession: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', {
        name: "We couldn't check your payment yet",
      })
    ).toBeVisible();
    await expect(
      canvas.queryByTestId('upgrade-profile-preview')
    ).not.toBeInTheDocument();
  },
};

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl'>
      <Story />
    </div>
  );
}

export const Rtl: Story = { decorators: [RtlFrame] };
