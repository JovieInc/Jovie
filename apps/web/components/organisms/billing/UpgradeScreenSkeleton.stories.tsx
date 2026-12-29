import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { expect } from 'storybook/test';
import { UpgradeScreenSkeleton } from './UpgradeScreenSkeleton';

const meta = {
  title: 'Organisms/Billing/UpgradeScreenSkeleton',
  component: UpgradeScreenSkeleton,
  parameters: { layout: 'fullscreen' },
  args: { variant: 'offer' },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('.rounded-t-3xl')).toBeNull();
  },
} satisfies Meta<typeof UpgradeScreenSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const LoadingOffer: Story = {};

export const LoadingConfirmation: Story = { args: { variant: 'confirmation' } };

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl'>
      <Story />
    </div>
  );
}

export const Rtl: Story = { decorators: [RtlFrame] };
