import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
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
  it('carries the artist verbatim without a handle or plan', async () => {
    const user = userEvent.setup();
    const { container, rerender } = render(<MarketingArtistClose />);
    const form = screen.getByRole('form');
    const field = screen.getByRole<HTMLInputElement>('searchbox', {
      name: 'Artist name for profile search',
    });
    await user.type(field, 'MØ & Ivo');
    rerender(<MarketingArtistClose />);
    expect(field).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('searchbox')).toHaveValue('MØ & Ivo');
    await expectNoA11yViolations(container);
    expect(form).toHaveAttribute('action', '/start');
    expect([...new FormData(form as HTMLFormElement)]).toEqual([
      ['artist_name', field.value],
    ]);
  });
});
