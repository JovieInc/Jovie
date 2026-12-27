import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CompactCountdown } from './CompactCountdown';

const meta = {
  title: 'Features/Release/CompactCountdown',
  component: CompactCountdown,
  parameters: {
    layout: 'centered',
  },
  args: {
    timeLeft: { days: 14, hours: 3, minutes: 22 },
  },
} satisfies Meta<typeof CompactCountdown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Nothing left to count: the hours and minutes still hold their places. */
export const Empty: Story = {
  args: {
    timeLeft: { days: 0, hours: 0, minutes: 0 },
  },
};

/** The longest row: three columns with three-digit days, in a narrow box. */
export const LongContent: Story = {
  args: {
    timeLeft: { days: 364, hours: 23, minutes: 59 },
  },
  decorators: [
    Story => (
      <div className='w-32'>
        <Story />
      </div>
    ),
  ],
};

/** Right-to-left pages keep the columns in reading order. */
export const RtlOverflow: Story = {
  args: {
    timeLeft: { days: 364, hours: 23, minutes: 59 },
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='w-32'>
        <Story />
      </div>
    ),
  ],
};
