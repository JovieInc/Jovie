import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { BillingStatusData } from '@/lib/queries';
import { CurrentPlanCard } from './CurrentPlanCard';

const proBilling: BillingStatusData = {
  isPro: true,
  plan: 'pro',
  hasStripeCustomer: true,
  stripeSubscriptionId: 'sub_123',
  stale: false,
  staleReason: null,
  trialStartedAt: null,
  trialEndsAt: null,
  trialNotificationsSent: 0,
};

function QueryProvider({ children }: { readonly children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function Frame({
  children,
  rtl = false,
  width = 'max-w-lg',
}: {
  readonly children: ReactNode;
  readonly rtl?: boolean;
  readonly width?: string;
}) {
  return (
    <div dir={rtl ? 'rtl' : undefined} lang={rtl ? 'ar' : undefined}>
      <div className={width}>{children}</div>
    </div>
  );
}

/**
 * Rendered states of the current-plan card: no billing history, a limited
 * plan, a card narrower than its copy, and the card in RTL.
 */
const meta = {
  title: 'Organisms/Billing/CurrentPlanCard/States',
  component: CurrentPlanCard,
  parameters: { layout: 'padded' },
  decorators: [
    Story => (
      <QueryProvider>
        <Story />
      </QueryProvider>
    ),
  ],
  args: {
    billingInfo: proBilling,
    defaultPriceId: 'price_123',
  },
} satisfies Meta<typeof CurrentPlanCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no billing history at all. */
export const EmptyNoBilling: Story = {
  args: {
    billingInfo: {
      ...proBilling,
      isPro: false,
      plan: null,
      hasStripeCustomer: false,
      stripeSubscriptionId: null,
    },
    defaultPriceId: undefined,
  },
};

/** Long content: the card is narrower than its plan copy. */
export const LongContentNarrowCard: Story = {
  render: args => (
    <Frame width='max-w-xs'>
      <CurrentPlanCard {...args} />
    </Frame>
  ),
};

/** Permission denied: the plan is limited and the upgrade gate is visible. */
export const PermissionDeniedLimitedPlan: Story = {
  args: {
    billingInfo: { ...proBilling, isPro: false, plan: null },
    defaultPriceId: undefined,
  },
};

/** Right to left: the plan card in an Arabic document. */
export const RtlOverflow: Story = {
  render: args => (
    <Frame rtl>
      <CurrentPlanCard {...args} />
    </Frame>
  ),
};
