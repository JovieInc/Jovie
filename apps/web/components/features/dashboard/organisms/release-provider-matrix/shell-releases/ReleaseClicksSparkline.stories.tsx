import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseClicksSparkline } from './ReleaseClicksSparkline';

const meta = {
  title: 'Dashboard/Releases/ReleaseClicksSparkline',
  component: ReleaseClicksSparkline,
  args: { series: [1, 3, 2, 5, 4, 6, 8] },
} satisfies Meta<typeof ReleaseClicksSparkline>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Rising: Story = {};

export const NoData: Story = { args: { series: null } };
