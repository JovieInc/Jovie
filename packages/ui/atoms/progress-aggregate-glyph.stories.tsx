import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProgressAggregateGlyph } from './progress-aggregate-glyph';

const meta: Meta<typeof ProgressAggregateGlyph> = {
  title: 'UI/Atoms/ProgressAggregateGlyph',
  component: ProgressAggregateGlyph,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
};
export default meta;
type Story = StoryObj<typeof meta>;

export const ParentRollup: Story = {
  args: {
    completed: 14,
    total: 33,
  },
};

export const RingOnly: Story = {
  args: {
    completed: 4,
    total: 8,
    showFraction: false,
  },
};
