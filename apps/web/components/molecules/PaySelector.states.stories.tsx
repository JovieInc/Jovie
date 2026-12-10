import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { fn } from 'storybook/test';
import { PaySelector } from './PaySelector';

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar' className='w-80 bg-base p-4'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the tip amount selector: no preset amounts, a provider
 * without an eligible method, a crowded row of amounts, an unavailable
 * payment route, and the selector in a right-to-left layout.
 */
const meta = {
  title: 'Molecules/PaySelector/States',
  component: PaySelector,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-80 bg-base p-4'>
        <Story />
      </div>
    ),
  ],
  args: {
    onContinue: fn(),
  },
} satisfies Meta<typeof PaySelector>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no preset amounts, so the grid has nothing to offer. */
export const EmptyNoAmounts: Story = {
  args: { amounts: [] },
};

/** Partial: a payment label without an eligible method. */
export const PartialLabelWithoutMethod: Story = {
  args: { paymentLabel: 'Venmo' },
};

/** Long content: many presets and a long provider label. */
export const LongContentManyAmounts: Story = {
  args: {
    amounts: [1, 3, 5, 10, 20, 50, 100, 250, 500],
    primaryLabel: 'Continue to the secure checkout with your selected amount',
  },
};

/** Offline: the provider is known but unavailable for this transaction. */
export const OfflineUnavailableProvider: Story = {
  args: {
    paymentMethod: {
      id: 'apple-pay',
      label: 'Apple Pay',
      availability: 'unavailable',
    },
  },
};

/** Right to left: the amount selector in an Arabic checkout. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
