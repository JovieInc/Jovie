import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarketingInlineLink } from './MarketingInlineLink';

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
});
