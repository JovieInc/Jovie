import { Button } from '@jovie/ui';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { UpgradeButton } from './UpgradeButton';

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  track: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/lib/analytics', () => ({ track: mocks.track }));
describe('UpgradeButton', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, '', '/app/settings/billing?tab=plan');
  });
  it('opens explicit checkout with a safe return even with a cached price', async () => {
    const { container } = render(<UpgradeButton priceId='old' />);
    fireEvent.click(screen.getByRole('button'));
    const url = new URL(mocks.push.mock.calls[0][0], 'https://jovie.invalid');
    expect(url.pathname).toBe('/onboarding/checkout');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      plan: 'pro',
      interval: 'month',
      source: 'intent',
      returnTo: '/app/settings/billing?tab=plan',
    });
    await expectNoA11yViolations(container);
  });
  it('comes back to the app when it was opened from outside it', () => {
    window.history.replaceState({}, '', '/pricing');
    render(<UpgradeButton />);
    fireEvent.click(screen.getByRole('button'));
    const url = new URL(mocks.push.mock.calls[0][0], 'https://jovie.invalid');
    expect(url.searchParams.get('returnTo')).toBe('/app');
  });
  it('opens the same offer from a quiet in-place plan gate', () => {
    render(<UpgradeButton notice={{ shape: 'row', title: 'Needs Pro' }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Get Pro' }));
    expect(mocks.push).toHaveBeenCalledWith(
      expect.stringMatching(/^\/onboarding\/checkout\?/)
    );
  });
  it('preserves disabled child controls', () => {
    render(
      <UpgradeButton asChild>
        <Button disabled>Upgrade</Button>
      </UpgradeButton>
    );
    fireEvent.click(screen.getByRole('button'));
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
