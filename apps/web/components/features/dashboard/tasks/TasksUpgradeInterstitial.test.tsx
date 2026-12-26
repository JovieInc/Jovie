import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PRO_PLAN_DISPLAY_NAME as PRO_NAME } from '@/lib/config/plan-prices';
import { idleBillingQueries } from '@/tests/fixtures/idle-billing-queries';
import {
  CompactReleasePlanUpgradeCard,
  ReleasePlanUpgradeInterstitial,
} from './TasksUpgradeInterstitial';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/lib/analytics', () => ({
  track: vi.fn(),
  useFeatureFlag: () => false,
}));

vi.mock('@/lib/queries', () => idleBillingQueries);

describe('TasksUpgradeInterstitial', () => {
  it('names the canonical paid plan on the compact upgrade CTA', () => {
    render(<CompactReleasePlanUpgradeCard onDismiss={() => {}} />);

    expect(
      screen.getByRole('button', { name: `Upgrade to ${PRO_NAME}` })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Maybe Later' })
    ).toBeInTheDocument();
  });

  it('binds the release title into the release-plan upsell copy', () => {
    render(<ReleasePlanUpgradeInterstitial releaseTitle='Skyline Dreams' />);

    expect(
      screen.getByText(/track the tasks for Skyline Dreams/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `Upgrade to ${PRO_NAME}` })
    ).toBeInTheDocument();
  });
});

describe('TasksUpgradeInterstitial scale tokens', () => {
  it('uses the 16px text-base step instead of the text-lg alias', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(
      join(import.meta.dirname, 'TasksUpgradeInterstitial.tsx'),
      'utf8'
    );

    expect(source).not.toMatch(/(?<![\w-])text-lg\b/);
    expect(source).toContain('text-base');
  });
});

describe('TasksUpgradeInterstitial colour tokens', () => {
  it('uses a neutral lock on the borderless sidebar prompt', () => {
    const { container } = render(
      <CompactReleasePlanUpgradeCard onDismiss={() => {}} />
    );

    const badge = container.querySelector('svg');
    expect(
      screen.getByTestId('compact-release-plan-upgrade-card')
    ).not.toHaveClass('border');
    expect(badge).toHaveClass('text-tertiary-token');
    expect(badge).not.toHaveClass('text-amber-700');
  });
});
