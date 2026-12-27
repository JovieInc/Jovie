import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Suspense } from 'react';
import { expect } from 'storybook/test';
import { GtmFunnelSkeleton } from './GtmFunnel';

const meta = {
  title: 'Features/Admin/Leads/GtmFunnel',
  component: GtmFunnelSkeleton,
  parameters: {
    layout: 'centered',
    jovie: {
      uncoveredProps: ['counts'],
    },
  },
} satisfies Meta<typeof GtmFunnelSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const LoadingReport: Story = {
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll('.skeleton')).toHaveLength(9);
  },
};

// A dropped connection leaves the last streamed fallback on screen.
export const OfflineStream: Story = {
  render: () => (
    <Suspense fallback={<GtmFunnelSkeleton />}>
      {new Promise<never>(() => {})}
    </Suspense>
  ),
};
