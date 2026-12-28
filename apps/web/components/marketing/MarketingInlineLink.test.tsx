import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { MarketingInlineLink } from './MarketingInlineLink';

vi.mock('next/link', () => ({
  default: ({
    prefetch,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean }) => (
    <a data-test-prefetch={String(prefetch)} {...props} />
  ),
}));

describe('MarketingInlineLink', () => {
  it('renders an underlined, focus-visible in-prose link', () => {
    render(<MarketingInlineLink href='/support'>Support</MarketingInlineLink>);

    const link = screen.getByRole('link', { name: 'Support' });
    expect(link).toHaveAttribute('href', '/support');
    expect(link).toHaveClass(
      'underline',
      'text-primary-token',
      'focus-visible:ring-2'
    );
  });

  it('never loads its target ahead, since it can point at a file', () => {
    render(<MarketingInlineLink href='/llms.txt'>Guide</MarketingInlineLink>);

    expect(screen.getByRole('link', { name: 'Guide' })).toHaveAttribute(
      'data-test-prefetch',
      'false'
    );
  });
});
