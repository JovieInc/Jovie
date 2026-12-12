import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LineChart } from './line-chart';

const meta = {
  title: 'UI/Charts/LineChart',
  component: LineChart,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
  args: {
    label: 'Daily net flow',
    series: [{ id: 'flow', values: [6, 2, -2, 3, 4, 2], metric: 'other' }],
    width: 400,
    height: 200,
  },
} satisfies Meta<typeof LineChart>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const AreaWithGap: Story = {
  args: {
    form: 'area',
    series: [{ id: 'flow', values: [6, 2, null, -3, -1], metric: 'other' }],
  },
};

export const Compact: Story = {
  args: {
    form: 'sparkline',
    width: 60,
    height: 16,
  },
};
