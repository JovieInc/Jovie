import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarketingLinkList } from './MarketingLinkList';

describe('MarketingLinkList', () => {
  it('renders each item as a link with its description', () => {
    render(
      <MarketingLinkList
        items={[
          {
            href: '/openapi.json',
            label: 'OpenAPI 3.1 contract',
            description: 'The machine-readable contract.',
          },
          {
            href: '/llms.txt',
            label: 'llms.txt',
            description: 'A concise guide.',
          },
        ]}
      />
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(
      screen.getByRole('link', { name: 'OpenAPI 3.1 contract' })
    ).toHaveAttribute('href', '/openapi.json');
    expect(screen.getByRole('link', { name: 'llms.txt' })).toHaveAttribute(
      'href',
      '/llms.txt'
    );
    expect(screen.getByText('A concise guide.')).toBeInTheDocument();
  });
});
