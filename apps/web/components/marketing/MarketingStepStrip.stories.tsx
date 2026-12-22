import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { INSTANT_MERCH_COPY } from '@/data/instantMerchCopy';
import { MarketingStepStrip } from './MarketingStepStrip';

const meta = {
  title: 'Marketing/MarketingStepStrip',
  component: MarketingStepStrip,
  args: {
    steps: INSTANT_MERCH_COPY.flow.steps,
    stepTitleClassName: 'text-balance text-lg font-medium text-primary-token',
  },
} satisfies Meta<typeof MarketingStepStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
