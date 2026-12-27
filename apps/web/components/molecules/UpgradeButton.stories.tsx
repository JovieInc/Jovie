import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { PRO_PLAN_DISPLAY_NAME as PRO_NAME } from '@/lib/config/plan-prices';
import {
  LocalCheckoutApi,
  STORY_PRICE_ID,
  UpgradeQueryProvider,
} from '@/tests/fixtures/upgrade-checkout-story';
import { UpgradeButton } from './UpgradeButton';

const meta = {
  title: 'Molecules/UpgradeButton',
  component: UpgradeButton,
  parameters: {
    nextjs: { appDirectory: true, navigation: { pathname: '/app' } },
    layout: 'centered',
  },
  decorators: [
    Story => (
      <UpgradeQueryProvider>
        <Story />
      </UpgradeQueryProvider>
    ),
  ],
  args: {
    variant: 'primary',
    size: 'md',
  },
} satisfies Meta<typeof UpgradeButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  decorators: [
    Story => (
      <LocalCheckoutApi reply='server-error'>
        <Story />
      </LocalCheckoutApi>
    ),
  ],
};

export const DefaultPrice: Story = {
  decorators: [
    Story => (
      <LocalCheckoutApi reply='pending'>
        <Story />
      </LocalCheckoutApi>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = await canvas.findByRole('button', {
      name: `Upgrade to ${PRO_NAME}`,
    });
    await userEvent.click(button);
    await expect(canvas.getByRole('button')).toBeEnabled();
  },
};

export const Secondary: Story = {
  args: {
    variant: 'secondary',
  },
};

export const CustomLabel: Story = {
  args: {
    children: 'Go Pro',
  },
};

export const Small: Story = {
  args: {
    size: 'sm',
  },
};

export const PendingPricing: Story = {
  args: { priceId: STORY_PRICE_ID },
  decorators: [
    Story => (
      <LocalCheckoutApi reply='pending'>
        <Story />
      </LocalCheckoutApi>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button'));
    await expect(canvas.getByRole('button')).toBeEnabled();
  },
};

export const PricingError: Story = {
  args: { priceId: STORY_PRICE_ID },
  decorators: [
    Story => (
      <LocalCheckoutApi reply='server-error'>
        <Story />
      </LocalCheckoutApi>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button'));
    await expect(canvas.getByRole('button')).toBeEnabled();
  },
};

export const Offline: Story = {
  args: { priceId: STORY_PRICE_ID },
  decorators: [
    Story => (
      <LocalCheckoutApi reply='offline'>
        <Story />
      </LocalCheckoutApi>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button'));
    await expect(canvas.getByRole('button')).toBeEnabled();
  },
};

export const LongContent: Story = {
  args: {
    children: `Upgrade to ${PRO_NAME} and see your release results`,
  },
  render: args => (
    <div className='w-64'>
      <UpgradeButton {...args} />
    </div>
  ),
};

export const RtlOverflow: Story = {
  args: {
    children: 'الترقية إلى الحضور الفني',
  },
  render: args => (
    <div dir='rtl' className='w-64'>
      <UpgradeButton {...args} />
    </div>
  ),
};

export const ComposedButton: Story = {
  args: {
    asChild: true,
    children: (
      <Button type='button' variant='secondary'>
        Upgrade to {PRO_NAME}
      </Button>
    ),
  },
  decorators: [
    Story => (
      <LocalCheckoutApi reply='server-error'>
        <Story />
      </LocalCheckoutApi>
    ),
  ],
};

export const PreReleaseNotice: Story = {
  args: {
    notice: { shape: 'row', title: 'Which music app people tap' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Get Pro' })
    ).toBeEnabled();
  },
};
