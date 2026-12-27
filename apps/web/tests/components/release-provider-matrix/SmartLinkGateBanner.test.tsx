import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SmartLinkGateBanner } from '@/features/dashboard/organisms/release-provider-matrix/SmartLinkGateBanner';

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

describe('SmartLinkGateBanner', () => {
  it('renders the soft-cap copy and support action', () => {
    render(
      <SmartLinkGateBanner mode='soft-cap' releasedCount={124} softCap={100} />
    );

    expect(screen.getByText('You have 124 smart links')).toBeInTheDocument();
    expect(screen.getByText('Email support')).toBeInTheDocument();
  });

  it('uses a quiet System B text token for the gate icon', () => {
    render(
      <SmartLinkGateBanner mode='soft-cap' releasedCount={124} softCap={100} />
    );

    const icon = screen.getByTestId('gate-icon');

    expect(icon).toHaveClass('h-4', 'w-4', 'text-tertiary-token');
    expect(icon.className).not.toContain('--linear-accent');
  });
});
