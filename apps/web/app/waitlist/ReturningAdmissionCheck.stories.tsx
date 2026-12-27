import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { AdmissionControl } from './ReturningAdmissionCheck';

const meta = {
  title: 'Onboarding/ReturningAdmissionCheck',
  component: AdmissionControl,
  args: { onCheck: fn(), status: 'no-op' },
} satisfies Meta<typeof AdmissionControl>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Partial: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Check Again' }));
    await expect(args.onCheck).toHaveBeenCalledOnce();
  },
};
export const Loading: Story = {
  args: { status: 'pending' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button')).toBeDisabled();
  },
};
export const ErrorRetry: Story = {
  args: { status: 'error' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toBeVisible();
    await expect(canvas.getByRole('button')).toBeEnabled();
  },
};
// The claim endpoint has the same safe retry state for a network failure and a rejected request.
export const Offline: Story = { ...ErrorRetry };
export const PermissionDenied: Story = { ...ErrorRetry };
export const LongContent: Story = {
  ...ErrorRetry,
  decorators: [
    Story => (
      <div className='max-w-32'>
        <Story />
      </div>
    ),
  ],
};
export const RtlOverflow: Story = {
  ...LongContent,
  decorators: [
    Story => (
      <div className='max-w-32' dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
