import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useLayoutEffect } from 'react';
import { expect } from 'storybook/test';
import { PayView } from './PayView';

type StoryApiMock = (request: {
  url: URL;
  init?: RequestInit;
}) => Response | Promise<Response> | undefined;

/** Answer the public capability lookup without sending a request to Stripe. */
function CheckoutLookup({
  available = false,
  children,
}: {
  readonly available?: boolean;
  readonly children: ReactNode;
}) {
  useLayoutEffect(() => {
    const mockWindow = window as Window & { __jovieApiMock?: StoryApiMock };
    const previous = mockWindow.__jovieApiMock;
    mockWindow.__jovieApiMock = request => {
      if (
        request.url.pathname !== '/api/tips/create-checkout' ||
        (request.init?.method && request.init.method !== 'GET')
      ) {
        return previous?.(request);
      }
      if (available) {
        return Response.json({
          available: true,
          profileId: '123e4567-e89b-12d3-a456-426614174000',
        });
      }
      return Response.json(
        { error: 'Checkout temporarily unavailable' },
        { status: 503 }
      );
    };
    return () => {
      mockWindow.__jovieApiMock = previous;
    };
  }, [available]);
  return <>{children}</>;
}

const meta = {
  title: 'Profile/PayView',
  component: PayView,
  args: {
    artistHandle: 'demo',
    venmoLink: 'https://venmo.com/demo',
  },
} satisfies Meta<typeof PayView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PayNow: Story = {};

export const CardCheckoutAvailable: Story = {
  args: { artistHandle: 'Demo' },
  decorators: [
    Story => (
      <CheckoutLookup available>
        <Story />
      </CheckoutLookup>
    ),
  ],
  play: async ({ canvas }) => {
    await expect(
      await canvas.findByRole('button', {
        name: 'Pay $10 with Apple Pay / Card',
      })
    ).toBeVisible();
  },
};

/** The checkout lookup fails: card payment is withheld and Venmo still works. */
export const ErrorCheckoutLookupFailed: Story = {
  decorators: [
    Story => (
      <CheckoutLookup>
        <Story />
      </CheckoutLookup>
    ),
  ],
};

/**
 * The lookup fails and the saved Venmo link is broken (not a venmo.com
 * address), so no payment route is left and the view says so plainly.
 */
export const ErrorNoPaymentRoute: Story = {
  args: {
    venmoLink: 'https://venmo-payments.example.net/demo',
  },
  decorators: [
    Story => (
      <CheckoutLookup>
        <Story />
      </CheckoutLookup>
    ),
  ],
};
