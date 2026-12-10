import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { expect, within } from 'storybook/test';
import { OFFER } from '@/lib/billing/offer/offer';
import { queryKeys } from '@/lib/queries/keys';
import type { BillingStatusData } from '@/lib/queries/useBillingStatusQuery';
import type { PricingOptionsResponse } from '@/lib/queries/usePricingOptionsQuery';
import { SmartLinkGateBanner } from './SmartLinkGateBanner';

const freeBilling: BillingStatusData = {
  isPro: false,
  plan: 'free',
  hasStripeCustomer: false,
  stripeSubscriptionId: null,
  stale: false,
  staleReason: null,
  trialStartedAt: null,
  trialEndsAt: null,
  trialNotificationsSent: 0,
};

type BillingState = 'ready' | 'loading' | 'error' | 'offline';

function BillingStoryShell({
  children,
  billingState,
}: {
  readonly children: ReactNode;
  readonly billingState: BillingState;
}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, staleTime: Infinity },
    },
  });
  const queryKey = queryKeys.billing.status();
  if (billingState === 'ready') {
    queryClient.setQueryData(queryKey, freeBilling);
  } else if (billingState === 'loading') {
    void queryClient.prefetchQuery({
      queryKey,
      queryFn: () => new Promise<BillingStatusData>(() => {}),
    });
  } else {
    queryClient
      .getQueryCache()
      .build<BillingStatusData, Error>(queryClient, { queryKey })
      .setState({
        status: 'error',
        error:
          billingState === 'offline'
            ? new TypeError('Failed to fetch billing status')
            : new Error('Billing status is unavailable'),
        fetchStatus: 'idle',
      });
  }
  queryClient.setQueryData<PricingOptionsResponse>(
    queryKeys.billing.pricingOptions(),
    {
      options: [
        {
          priceId: 'price_artist_presence_monthly_story',
          amount: OFFER.plans.pro.amountCents,
          currency: OFFER.currency,
          interval: OFFER.plans.pro.interval,
          description: OFFER.plans.pro.displayName,
          plan: 'pro',
        },
      ],
      priceLock: null,
    }
  );
  return (
    <QueryClientProvider client={queryClient}>
      <div className='max-w-md'>{children}</div>
    </QueryClientProvider>
  );
}

const withBilling: Decorator = (Story, { parameters }) => (
  <BillingStoryShell billingState={parameters.billingState ?? 'ready'}>
    <Story />
  </BillingStoryShell>
);

const withRtl: Decorator = Story => (
  <div dir='rtl'>
    <Story />
  </div>
);

const meta = {
  title: 'Dashboard/Organisms/ReleaseProviderMatrix/SmartLinkGateBanner States',
  component: SmartLinkGateBanner,
  parameters: { layout: 'padded' },
  decorators: [withBilling],
  args: { mode: 'unreleased', unreleasedCount: 3 },
} satisfies Meta<typeof SmartLinkGateBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

const expectNoUpgrade: NonNullable<Story['play']> = async ({
  canvasElement,
}) => {
  await expect(
    within(canvasElement).queryByRole('complementary')
  ).not.toBeInTheDocument();
};

export const LoadingBillingStatus: Story = {
  args: meta.args,
  parameters: { billingState: 'loading' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('status', { name: 'Checking Subscription Availability' })
    ).toBeVisible();
    await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
  },
};

export const ErrorBillingStatus: Story = {
  args: meta.args,
  parameters: { billingState: 'error' },
  play: expectNoUpgrade,
};

export const OfflineBillingStatus: Story = {
  args: meta.args,
  parameters: { billingState: 'offline' },
  play: expectNoUpgrade,
};

export const PartialUpcomingReleaseDetails: Story = {
  args: { mode: 'unreleased', unreleasedCount: 1 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('You have 1 upcoming release')).toBeVisible();
    await expect(
      canvas.queryByText(/untitled|unknown/i)
    ).not.toBeInTheDocument();
  },
};

/** Long content: seven-digit counts wrap inside the narrow banner. */
export const LongContentLargeCounts: Story = {
  args: { mode: 'soft-cap', releasedCount: 1234567, softCap: 1000000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText('You have 1234567 smart links')
    ).toBeVisible();
    await expect(
      canvas.getByRole('link', { name: 'Email support' })
    ).toBeVisible();
  },
};

/** Permission denied: a free plan cannot open pre-release pages. */
export const PermissionDeniedUnreleasedOnFreePlan: Story = {
  args: { mode: 'unreleased', unreleasedCount: 1 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('complementary', { name: 'Smart Link Upgrade Prompt' })
    ).toBeVisible();
    await expect(canvas.getByText('You have 1 upcoming release')).toBeVisible();
  },
};

/** Right-to-left: the soft-cap notice inside an RTL document. */
export const RtlSoftCap: Story = {
  args: { mode: 'soft-cap', releasedCount: 104, softCap: 100 },
  decorators: [withRtl],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('complementary', {
        name: 'Smart Link Limit Notice',
      })
    ).toBeVisible();
  },
};
