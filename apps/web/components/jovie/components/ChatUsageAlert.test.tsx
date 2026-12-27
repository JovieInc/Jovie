import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ChatUsageAlert } from './ChatUsageAlert';

const usage = vi.hoisted(() => vi.fn());
const checkout = await vi.hoisted(async () => {
  const { createUpgradeCheckoutFixture } = await import(
    '@/tests/fixtures/upgrade-checkout'
  );
  return createUpgradeCheckoutFixture();
});
vi.mock('@/lib/analytics', () => ({
  track: checkout.track,
  useFeatureFlag: () => true,
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: checkout.push }),
}));
vi.mock('@/lib/queries', () => ({
  useChatUsageQuery: usage,
  useCheckoutMutation: () => ({
    mutate: checkout.mutate,
    reset: checkout.reset,
    isPending: false,
    error: null,
  }),
  usePricingOptionsQuery: () => checkout.pricing,
}));
beforeEach(() => vi.clearAllMocks());

const exhausted = {
  plan: 'free',
  used: 15,
  remaining: 0,
  weeklyLimit: 15,
  warningThreshold: 3,
  isExhausted: true,
  isNearLimit: true,
};
describe('ChatUsageAlert', () => {
  it('replaces the box until the allowance returns and keeps the draft', async () => {
    usage.mockReturnValue({ data: exhausted });
    const view = (
      <ChatUsageAlert>
        <textarea value='A draft' readOnly />
      </ChatUsageAlert>
    );
    const { container, rerender } = render(view);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('That’s your 15 messages this week')).toBeVisible();
    expect(
      screen.getByText('Pro gives you 70 a week, for $20 a month')
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Get Pro' }));
    expect(checkout.mutate).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
    usage.mockReturnValue({
      data: {
        ...exhausted,
        used: 0,
        remaining: 15,
        isExhausted: false,
        isNearLimit: false,
      },
    });
    rerender(
      <ChatUsageAlert>
        <textarea value='A draft' readOnly />
      </ChatUsageAlert>
    );
    expect(screen.getByRole('textbox')).toHaveValue('A draft');
  });
  it('shows a quiet warning with the composer', () => {
    usage.mockReturnValue({
      data: { ...exhausted, used: 14, remaining: 1, isExhausted: false },
    });
    render(
      <ChatUsageAlert>
        <textarea />
      </ChatUsageAlert>
    );
    expect(screen.getByText('1 message left this week')).toBeVisible();
    expect(screen.getByRole('textbox')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('shows a reset weekday without selling Pro twice', () => {
    usage.mockReturnValue({
      data: { ...exhausted, plan: 'pro', resetAt: '2030-01-07T12:00:00Z' },
    });
    render(<ChatUsageAlert />);
    expect(screen.getByText('You have more on Monday')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('keeps the composer available before the first read', () => {
    usage.mockReturnValue({});
    render(
      <ChatUsageAlert>
        <textarea />
      </ChatUsageAlert>
    );
    expect(screen.getByRole('textbox')).toBeVisible();
  });
});
