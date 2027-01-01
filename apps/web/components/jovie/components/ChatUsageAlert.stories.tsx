import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { ENTITLEMENT_REGISTRY } from '@/lib/entitlements/registry';
import type { ChatUsageData } from '@/lib/queries';
import { queryKeys } from '@/lib/queries/keys';
import { LocalCheckoutApi } from '@/tests/fixtures/upgrade-checkout-story';
import { ChatUsageAlert } from './ChatUsageAlert';

const proLimit = ENTITLEMENT_REGISTRY.pro.limits.aiWeeklyMessageLimit;
const freeLimit = ENTITLEMENT_REGISTRY.free.limits.aiWeeklyMessageLimit;
const nearLimitFree: ChatUsageData = {
  plan: 'free',
  used: freeLimit - 1,
  remaining: 1,
  weeklyLimit: freeLimit,
  warningThreshold: 3,
  isNearLimit: true,
  isExhausted: false,
};

/**
 * Seeds the chat usage query for one story. `undefined` leaves the first read
 * in flight forever, which is the loading frame.
 */
function UsageQuery({
  usage,
  children,
}: {
  readonly usage: ChatUsageData | undefined;
  readonly children: ReactNode;
}) {
  const [client] = useState(() => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    if (usage) queryClient.setQueryData(queryKeys.chat.usage(), usage);
    else
      void queryClient.prefetchQuery({
        queryKey: queryKeys.chat.usage(),
        queryFn: () => new Promise<ChatUsageData>(() => {}),
      });
    return queryClient;
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function withUsage(
  usage: ChatUsageData | undefined,
  width = 'mx-auto w-full max-w-2xl'
) {
  return function UsageDecorator(Story: () => ReactNode) {
    return (
      <UsageQuery usage={usage}>
        <div className={width}>
          <Story />
        </div>
      </UsageQuery>
    );
  };
}

const meta = {
  decorators: [
    Story => (
      <LocalCheckoutApi reply='pending'>
        <Story />
      </LocalCheckoutApi>
    ),
  ],
  title: 'Jovie/Components/ChatUsageAlert',
  component: ChatUsageAlert,
  parameters: {
    layout: 'padded',
  },
} satisfies Meta<typeof ChatUsageAlert>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A free plan with one message left this week. */
export const Default: Story = {
  decorators: [withUsage(nearLimitFree)],
};

/** A paid plan near its limit shows the remaining count. */
export const NearLimitPaidPlan: Story = {
  decorators: [
    withUsage({
      ...nearLimitFree,
      plan: 'pro',
      used: proLimit - 1,
      weeklyLimit: proLimit,
    }),
  ],
};

/** The first usage read is in flight: no notice is drawn and no space is held. */
export const LoadingFirstRead: Story = {
  decorators: [withUsage(undefined)],
};

/** Healthy usage: there is nothing to warn about, so nothing renders. */
export const EmptyHealthyUsage: Story = {
  decorators: [
    withUsage({
      ...nearLimitFree,
      used: 2,
      remaining: freeLimit - 2,
      isNearLimit: false,
    }),
  ],
};

/** The free allowance is used up: sending is blocked until an upgrade. */
export const PermissionDeniedExhausted: Story = {
  decorators: [
    withUsage({
      ...nearLimitFree,
      used: freeLimit,
      remaining: 0,
      isExhausted: true,
    }),
  ],
};

/** Offline after a read: the last observed usage stays on screen. */
export const OfflineLastKnownUsage: Story = {
  decorators: [withUsage({ ...nearLimitFree, _stale: true })],
};

/** Large allowances at phone width: the copy and action wrap. */
export const LongContentPhoneWidth: Story = {
  decorators: [
    withUsage(
      {
        ...nearLimitFree,
        plan: 'max',
        used: 99_870,
        remaining: 130,
        weeklyLimit: 100_000,
        warningThreshold: 500,
      },
      'w-80'
    ),
  ],
};

/** Right to left: the notice row mirrors with the document direction. */
export const RtlLayout: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
    withUsage(nearLimitFree),
  ],
};

export const PartialMissingReset: Story = {
  decorators: [
    withUsage({
      ...nearLimitFree,
      plan: 'pro',
      used: proLimit,
      weeklyLimit: proLimit,
      remaining: 0,
      isExhausted: true,
    }),
  ],
};

export const ExhaustedPro: Story = {
  decorators: [
    withUsage({
      ...nearLimitFree,
      plan: 'pro',
      used: proLimit,
      weeklyLimit: proLimit,
      remaining: 0,
      isExhausted: true,
      resetAt: '2030-01-07T12:00:00Z',
    }),
  ],
};
