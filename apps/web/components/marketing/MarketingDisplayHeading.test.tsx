import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarketingDisplayHeading } from './MarketingDisplayHeading';

describe('MarketingDisplayHeading', () => {
  it('keeps the full text in the semantic heading before any font measurement', () => {
    render(
      <MarketingDisplayHeading as='h1'>Work in rhythm</MarketingDisplayHeading>
    );
    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Work in rhythm',
    });
    expect(heading).toHaveAttribute('data-marketing-display');
    expect(
      heading.querySelector('[data-marketing-display-measured]')
    ).toBeNull();
  });

  it('preserves the requested section hierarchy', () => {
    render(
      <MarketingDisplayHeading as='h2'>
        Find the right audience
      </MarketingDisplayHeading>
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Find the right audience' })
    ).toBeInTheDocument();
  });
});
