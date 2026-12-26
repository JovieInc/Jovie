import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  MarketingArtistClose,
  MarketingFeatureWide,
  MarketingPhoneFrame,
} from './MarketingFeatureLayouts';

describe('Shared artist story', () => {
  it('labels each product with its words', () => {
    render(
      <MarketingFeatureWide
        owner='story'
        headingId='profile'
        title='Profile'
        support='One page'
      >
        <MarketingPhoneFrame>Product</MarketingPhoneFrame>
      </MarketingFeatureWide>
    );
    expect(screen.getByRole('region', { name: 'Profile' })).toHaveTextContent(
      'Product'
    );
  });
  it('carries the artist verbatim without a handle or plan', () => {
    render(<MarketingArtistClose />);
    const form = screen.getByRole('form');
    const field = screen.getByRole<HTMLInputElement>('searchbox');
    field.value = 'MØ & Ivo';
    expect(form).toHaveAttribute('action', '/start');
    expect([...new FormData(form as HTMLFormElement)]).toEqual([
      ['artist_name', field.value],
    ]);
  });
});
