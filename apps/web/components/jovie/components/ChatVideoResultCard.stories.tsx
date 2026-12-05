import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ChatVideoResultCard } from './ChatVideoResultCard';

const meta = {
  title: 'Chat/ChatVideoResultCard',
  component: ChatVideoResultCard,
  args: {
    title: 'Deep End Visualizer',
    src: '/demo/jovie-demo.mp4',
    posterUrl: '/demo/jovie-demo-poster.jpg',
    durationSec: 95,
    actions: [
      { id: 'approve', label: 'Approve', onSelect: fn() },
      { id: 'regenerate', label: 'Regenerate', onSelect: fn() },
    ],
  },
} satisfies Meta<typeof ChatVideoResultCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const NoActions: Story = { args: { actions: [] } };
