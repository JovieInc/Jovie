import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarketingDocHeading } from './MarketingDocHeading';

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
