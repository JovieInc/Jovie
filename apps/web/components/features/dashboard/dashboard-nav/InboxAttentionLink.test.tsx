import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { InboxAttentionLink } from './InboxAttentionLink';

vi.mock('next/link', () => ({
  default: React.forwardRef<
    HTMLAnchorElement,
    React.ComponentPropsWithoutRef<'a'> & { readonly prefetch?: boolean }
  >(function TestLink({ prefetch, ...props }, ref) {
    return <a {...props} data-prefetch={String(prefetch)} ref={ref} />;
  }),
}));

describe('InboxAttentionLink', () => {
  it('keeps the bell reachable without announcing a count before measurement', () => {
    render(
      <InboxAttentionLink label='Home' itemId='home' attention='available' />
    );
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('link')).not.toHaveAccessibleName(
      /0 pending|caught up/i
    );
  });
  it('announces a single pending item in the singular', () => {
    render(
      <InboxAttentionLink
        label='Home'
        itemId='home'
        attention='available'
        pendingCount={1}
      />
    );
    expect(screen.getByRole('status')).toHaveAccessibleName('1 pending item');
  });

  it('links to the Inbox without prefetching and caps the pending badge', () => {
    render(
      <InboxAttentionLink
        label='Home'
        itemId='home'
        attention='available'
        pendingCount={140}
      />
    );
    const link = screen.getByRole('link', { name: 'Home' });
    expect(link).toHaveAttribute('href', APP_ROUTES.DASHBOARD);
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(link).toHaveAttribute('data-inbox-attention', 'available');
    expect(link).toHaveAttribute('data-navigation-item-id', 'home');
    const badge = screen.getByRole('status', { name: '140 pending items' });
    expect(badge).toHaveTextContent('99');
    expect(link).not.toContainElement(badge);
    expect(link).toHaveAccessibleName('Home');
  });

  it('draws the pending count neutral, never as a filled accent pill', () => {
    render(
      <InboxAttentionLink
        label='Home'
        itemId='home'
        attention='available'
        pendingCount={3}
      />
    );
    const count = screen.getByRole('status', { name: '3 pending items' });
    expect(count).toHaveClass('bg-surface-2', 'text-secondary-token');
    expect(count.className).not.toMatch(
      /\bbg-accent\b|text-\(--color-bg-base\)/
    );
  });

  it('carries no app-update dot: the shell update pill announces updates', () => {
    render(<InboxAttentionLink label='Home' itemId='home' attention='empty' />);
    expect(document.querySelector('[data-inbox-runtime-update]')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('acknowledges a pending navigation and forwards clicks', () => {
    const onClick = vi.fn(event => event.preventDefault());
    render(
      <InboxAttentionLink
        label='Home'
        itemId='home'
        attention='empty'
        navigationPending
        onClick={onClick}
      />
    );
    const link = screen.getByRole('link', { name: 'Home' });
    expect(link).toHaveAttribute('aria-busy', 'true');
    expect(link).toHaveAttribute('data-navigation-pending', 'true');
    expect(link).toHaveClass('bg-sidebar-accent-active');
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it.each([
    ['empty', { attention: 'empty' }],
    ['partial', { attention: 'unknown' }],
    ['pending', { attention: 'available', pendingCount: 3 }],
    ['long content', { attention: 'available', pendingCount: 140 }],
    ['navigation pending', { attention: 'empty', navigationPending: true }],
  ] as const)('has no accessibility violations when %s', async (_, props) => {
    const { container } = render(
      <InboxAttentionLink label='Home' itemId='home' {...props} />
    );
    await expectNoA11yViolations(container);
  });
});
