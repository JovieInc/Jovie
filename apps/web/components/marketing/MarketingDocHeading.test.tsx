import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarketingDocColumn, MarketingDocHeading } from './MarketingDocHeading';

describe('MarketingDocHeading', () => {
  it('labels its enclosing section', () => {
    render(
      <section aria-labelledby='quickstart-heading'>
        <MarketingDocHeading id='quickstart-heading'>
          Quickstart
        </MarketingDocHeading>
        <p>Fetch one public profile.</p>
      </section>
    );

    expect(
      screen.getByRole('heading', { level: 2, name: 'Quickstart' })
    ).toHaveAttribute('id', 'quickstart-heading');
    expect(
      screen.getByRole('region', { name: 'Quickstart' })
    ).toHaveTextContent('Fetch one public profile.');
  });
});

it.each(['page', 'prose'] as const)(
  'keeps the %s column on the page gutter',
  width => {
    render(
      <MarketingDocColumn width={width}>
        <p>Quickstart</p>
      </MarketingDocColumn>
    );
    const text = screen.getByText('Quickstart');
    expect(text.closest('.public-container')).toBeTruthy();
    expect(text.closest('.max-w-prose-canonical') !== null).toBe(
      width === 'prose'
    );
  }
);
