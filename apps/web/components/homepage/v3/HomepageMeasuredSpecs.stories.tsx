import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HOME_SPEC } from '@/data/homepageSpec';
import { HomepageMeasuredSpecs } from './HomepageMeasuredSpecs';
import './stage.css';
import './specs.css';

const meta = {
  title: 'Marketing/Homepage v3/Measured specs',
  component: HomepageMeasuredSpecs,
  parameters: { layout: 'fullscreen' },
  args: { listenServices: HOME_SPEC.listen },
} satisfies Meta<typeof HomepageMeasuredSpecs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ProfileSpecs: Story = {};

export const Empty: Story = { args: { receipts: {} } };

export const LongContent: Story = {
  decorators: [
    Story => (
      <div className='max-w-xs'>
        <Story />
      </div>
    ),
  ],
};

export const Rtl: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
