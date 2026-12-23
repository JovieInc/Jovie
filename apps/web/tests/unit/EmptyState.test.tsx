import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { EmptyState } from '@/components/molecules/EmptyState';
import { expectFlatState } from '@/tests/utils/flat-state';

vi.mock('next/link', () => {
  return {
    __esModule: true,
    default: ({
      href,
      children,
      ...rest
    }: {
      href: string;
      children: React.ReactNode;
      [key: string]: unknown;
    }) => (
      <a href={href} {...rest}>
        {children}
      </a>
    ),
  };
});

describe('EmptyState (canonical molecule API)', () => {
  it('keeps a quiet link action accessible and disables it while unavailable', () => {
    const action = { label: 'Refresh', href: '/app/admin' };
    const { rerender } = render(
      <EmptyState presentation='quiet' heading='No Data Yet' action={action} />
    );
    expect(screen.getByRole('status')).toHaveAccessibleName('No Data Yet');
    expect(screen.getByRole('link', { name: 'Refresh' })).toHaveAttribute(
      'href',
      '/app/admin'
    );
    rerender(
      <EmptyState
        presentation='quiet'
        heading='No Data Yet'
        action={{ ...action, disabled: true }}
      />
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  });

  it('renders heading, description, and greyscale icon without a nested panel', () => {
    render(
      <EmptyState
        heading='No Data Yet'
        description='Add content to see insights'
        icon={<span data-testid='test-icon'>*</span>}
      />
    );

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /no data yet/i })
    ).toBeInTheDocument();
    expect(screen.getByText(/add content/i)).toBeInTheDocument();
    expect(screen.getByTestId('test-icon')).toBeInTheDocument();
    const iconWrapper = screen.getByTestId('test-icon').parentElement;
    expect(iconWrapper?.className).toContain('text-tertiary-token');
    expect(iconWrapper?.className).not.toContain('bg-surface-1');
    expect(iconWrapper?.className).not.toContain('border-subtle');
    expect(screen.getByRole('status')).toHaveAttribute(
      'data-content-state',
      'empty'
    );
  });

  it('invokes primary action callback when clicked', () => {
    const handleClick = vi.fn();
    render(
      <EmptyState
        heading='Invite Your Audience'
        action={{ label: 'Share Profile', onClick: handleClick }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /share profile/i }));
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('renders a domain-owned CTA through the canonical action slot', () => {
    render(
      <EmptyState
        heading='No Events'
        description='Get alerted when shows are announced.'
        actionSlot={<button type='button'>Turn on event alerts</button>}
      />
    );

    expect(
      screen.getByRole('button', { name: 'Turn on event alerts' })
    ).toBeInTheDocument();
  });

  it('renders primary action as link when href is provided', () => {
    render(
      <EmptyState
        heading='Upgrade Your Plan'
        action={{ label: 'View Pricing', href: '/pricing' }}
      />
    );

    const link = screen.getByRole('link', { name: /view pricing/i });
    expect(link).toHaveAttribute('href', '/pricing');
  });

  it('supports disabled primary action', () => {
    const handleClick = vi.fn();
    render(
      <EmptyState
        heading='No Insights Yet'
        action={{
          label: 'Generating...',
          onClick: handleClick,
          disabled: true,
        }}
      />
    );

    const button = screen.getByRole('button', { name: /generating/i });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(handleClick).not.toHaveBeenCalled();
  });

  it('renders secondary action as a text link (button or href)', () => {
    const handleSecondary = vi.fn();
    render(
      <EmptyState
        heading='Need Permissions'
        secondaryAction={{ label: 'Request Access', onClick: handleSecondary }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /request access/i }));
    expect(handleSecondary).toHaveBeenCalledTimes(1);

    render(
      <EmptyState
        heading='Learn More'
        secondaryAction={{ label: 'Open Docs', href: 'https://docs.jov.ie' }}
      />
    );

    expect(screen.getByRole('link', { name: /open docs/i })).toHaveAttribute(
      'href',
      'https://docs.jov.ie'
    );
  });

  it('keeps error variant greyscale-first (semantic icon only)', () => {
    render(
      <EmptyState
        heading='Access Denied'
        variant='error'
        description='You do not have access'
        icon={<span data-testid='error-icon'>*</span>}
      />
    );

    const heading = screen.getByRole('heading', { name: /access denied/i });
    expect(screen.getByRole('status')).toHaveAttribute(
      'data-content-state',
      'error'
    );
    expect(heading.className).toContain('text-primary-token');
    expect(heading.className).not.toContain('text-error');
    expect(screen.getByTestId('error-icon').parentElement?.className).toContain(
      'text-error'
    );
  });

  it('gives the default heading the primary weight and keeps help text quiet', () => {
    render(
      <EmptyState
        heading='Bring in your releases'
        description='Jovie finds them on every service, with covers and credits.'
        action={{ label: 'Find My Music', onClick: () => {} }}
      />
    );

    const heading = screen.getByRole('heading', {
      name: 'Bring in your releases',
    });
    expect(heading).toHaveClass('text-lg', 'font-normal', 'text-primary-token');
    expect(
      screen.getByText(
        'Jovie finds them on every service, with covers and credits.'
      )
    ).toHaveClass('text-tertiary-token');
    expect(
      screen.getByRole('button', { name: 'Find My Music' })
    ).toHaveAttribute('data-variant', 'primary');
  });

  it('exposes a stable props surface for consumers', () => {
    const props = {
      icon: <span />,
      heading: 'Stable API',
      description: 'One sentence.',
      action: { label: 'Primary', onClick: () => undefined },
      secondaryAction: { label: 'Secondary', href: '/x' },
      variant: 'default' as const,
      size: 'sm' as const,
      className: 'custom',
      testId: 'empty-contract',
    };

    render(<EmptyState {...props} />);
    expect(screen.getByTestId('empty-contract')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Stable API' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Primary' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Secondary' })).toHaveAttribute(
      'href',
      '/x'
    );
  });

  it('provides an iconless workspace hierarchy without decorative chrome', () => {
    render(
      <EmptyState
        heading='No Contacts Yet'
        description='Add bookings, management, and press contacts.'
        presentation='workspace'
        className='min-h-full'
      />
    );

    const status = screen.getByRole('status');
    const heading = screen.getByRole('heading', { name: 'No Contacts Yet' });
    const description = screen.getByText(
      'Add bookings, management, and press contacts.'
    );

    expect(status.className).toContain('justify-center');
    expect(status.className).toContain('min-h-full');
    expect(status.querySelector('svg')).toBeNull();
    expect(heading.className).toContain('text-sm');
    expect(heading.className).toContain('font-semibold');
    expect(heading.className).toContain('tracking-tight');
    expect(heading.className).toContain('text-primary-token');
    expect(description.className).toContain('text-xs');
    // text-xs (same 0.75rem as --text-app) because tailwind-merge classifies
    // unknown text-* names into the color group and drops them when
    // text-secondary-token follows — text-xs is the known utility that
    // survives the merge at the dense 12px body size.
    expect(description.className).toContain('text-secondary-token');
    expect(description.className).toContain('max-w-md');
    expect(description.className).toContain('text-secondary-token');
    expect(description.className).toContain('mb-0');
  });

  it('lays the workspace presentation out flat with left-aligned content', () => {
    const { container } = render(
      <EmptyState
        heading='No Releases Yet'
        description='Import your catalog to see it here.'
        presentation='workspace'
        action={{ label: 'Connect Spotify', onClick: () => undefined }}
      />
    );

    expect(container.querySelector('[data-empty-state-card]')).toBeNull();
    expectFlatState(container);
    const content = container.querySelector(
      '[data-empty-state-content="workspace"]'
    );
    expect(content).not.toBeNull();
    expect(content).toHaveClass('text-left');
    // The single primary action row leads left, flat on the surface.
    const actionRow = content?.querySelector('div');
    expect(actionRow).not.toBeNull();
    expect(actionRow).toHaveClass('items-start');
    // The non-workspace presentation stays centered with no card.
    const bare = render(
      <EmptyState
        heading='No Matches'
        action={{ label: 'Go', onClick: () => undefined }}
      />
    );
    expect(bare.container.querySelector('[data-empty-state-card]')).toBeNull();
  });

  it('keeps action layout compact-first and inline at the small breakpoint', () => {
    render(
      <EmptyState
        heading='No Matches'
        action={{ label: 'Create Match', onClick: () => undefined }}
        secondaryAction={{ label: 'Clear Filters', onClick: () => undefined }}
      />
    );

    const actionGroup = screen.getByRole('button', {
      name: 'Create Match',
    }).parentElement;
    expect(actionGroup).toHaveClass(
      'max-w-full',
      'flex-col',
      'gap-2',
      'sm:flex-row',
      'sm:gap-3'
    );
  });
});
