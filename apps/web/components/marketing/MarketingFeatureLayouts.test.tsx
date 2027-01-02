import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MarketingPrimaryCta } from './MarketingCenteredStageHero';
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
      name: 'Start with your artist name.',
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

  it('offers one claim link and no search form when the close has artwork', async () => {
    const { container } = render(
      <MarketingArtistClose
        owner='link-analytics'
        words={{
          headingId: 'feature-close',
          title: 'Know what worked.',
          support: 'It starts with your first smart link.',
        }}
        action={
          <MarketingPrimaryCta
            primaryCta={{ href: '/start', label: 'Claim your name' }}
          />
        }
        backdrop={<div aria-hidden='true' />}
      />
    );

    const close = within(
      screen.getByRole('region', { name: 'Know what worked.' })
    );
    expect(close.getAllByRole('link')).toHaveLength(1);
    expect(
      close.getByRole('link', { name: 'Claim your name' })
    ).toHaveAttribute('href', '/start');
    expect(close.queryByRole('form')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
