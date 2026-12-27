import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { SignupRecovery } from './SignupRecovery';

const meta = {
  title: 'Onboarding/SignupRecovery',
  component: SignupRecovery,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', {
        name: args.context === 'billing/success' ? 'Check Again' : 'Try Again',
      })
    ).toBeEnabled();
    await expect(canvas.getByRole('link')).toBeVisible();
    await expect(canvas.getByTestId('onboarding-step-frame')).toBeVisible();
  },
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof SignupRecovery>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Setup: Story = { args: { context: '(dynamic)/start' } };
export const Claim: Story = { args: { context: 'claim' } };
export const Checkout: Story = { args: { context: 'onboarding/checkout' } };
export const Payment: Story = { args: { context: 'billing/success' } };
