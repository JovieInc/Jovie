import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SmartLinkGateBanner } from '@/features/dashboard/organisms/release-provider-matrix/SmartLinkGateBanner';
import type { NudgeState } from '@/lib/queries/usePlanGate';

vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({ children }: { children: ReactNode }) => (
    <button type='button' data-testid='shared-upgrade'>
      {children}
    </button>
  ),
}));

vi.mock('@/components/molecules/drawer', () => ({
  DrawerButton: ({
    children,
    asChild,
  }: {
    children: ReactNode;
    asChild?: boolean;
  }) => (asChild ? children : <button type='button'>{children}</button>),
  DrawerSurfaceCard: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock('@/lib/queries/usePricingOptionsQuery', () => ({
  usePricingOptionsQuery: () => ({ data: { priceLock: null } }),
}));

vi.mock('@/components/atoms/Icon', () => ({
  Icon: ({
    name,
    className,
    'aria-hidden': ariaHidden,
  }: {
    readonly name: string;
    readonly className?: string;
    readonly 'aria-hidden'?: boolean | 'false' | 'true';
  }) => (
    <span
      aria-hidden={ariaHidden}
      className={className}
      data-testid='gate-icon'
    >
      {name}
    </span>
  ),
}));

const mockNudgeState = vi.hoisted(() => ({
  value: 'never_trialed' as NudgeState,
}));

vi.mock('@/lib/queries/usePlanGate', async () => {
  const actual = await vi.importActual<
    typeof import('@/lib/queries/usePlanGate')
  >('@/lib/queries/usePlanGate');
  return {
    ...actual,
    usePlanGate: () => ({
      nudgeState: mockNudgeState.value,
      plan: 'free',
    }),
  };
});

function setNudgeState(state: NudgeState) {
  mockNudgeState.value = state;
}

describe('SmartLinkGateBanner', () => {
  it('renders the soft-cap copy and support action', () => {
    setNudgeState('never_trialed');
    render(
      <SmartLinkGateBanner mode='soft-cap' releasedCount={124} softCap={100} />
    );

    expect(screen.getByText('You have 124 smart links')).toBeInTheDocument();
    expect(screen.getByText('Email support')).toBeInTheDocument();
  });

  it('renders never-trialed unreleased copy', () => {
    setNudgeState('never_trialed');
    render(<SmartLinkGateBanner mode='unreleased' unreleasedCount={2} />);

    expect(
      screen.getByText('You have 2 upcoming releases')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Upgrade to Artist Presence' })
    ).toHaveAttribute('data-testid', 'shared-upgrade');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('does not show a locked feature paywall to an active trial', () => {
    setNudgeState('trial_late');
    render(<SmartLinkGateBanner mode='unreleased' unreleasedCount={2} />);

    expect(screen.queryByText(/upcoming release/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('shared-upgrade')).not.toBeInTheDocument();
  });

  it('renders reclaim copy for recently_lapsed users', () => {
    setNudgeState('recently_lapsed');
    render(<SmartLinkGateBanner mode='unreleased' unreleasedCount={1} />);

    expect(screen.getByText('1 upcoming release')).toBeInTheDocument();
    expect(screen.getByText('Reclaim Artist Presence')).toBeInTheDocument();
  });

  it('renders calm gain-framed copy for stale_lapsed users', () => {
    setNudgeState('stale_lapsed');
    render(<SmartLinkGateBanner mode='unreleased' unreleasedCount={3} />);

    expect(screen.getByText('3 upcoming releases')).toBeInTheDocument();
    expect(screen.getByText('Get Artist Presence')).toBeInTheDocument();
  });

  it('uses a quiet System B text token for the gate icon', () => {
    setNudgeState('never_trialed');
    render(
      <SmartLinkGateBanner mode='soft-cap' releasedCount={124} softCap={100} />
    );

    const icon = screen.getByTestId('gate-icon');

    expect(icon).toHaveClass('h-4', 'w-4', 'text-tertiary-token');
    expect(icon.className).not.toContain('--linear-accent');
  });
});
