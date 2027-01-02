import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FooterBranding } from './FooterBranding';

const viaJovieFooterHref = (artistHandle?: string) => {
  const base =
    '/start?utm_source=via_jovie&utm_medium=footer&utm_campaign=via-jovie-footer';
  if (!artistHandle) return base;
  return `${base}&utm_content=${encodeURIComponent(artistHandle)}`;
};

describe('FooterBranding', () => {
  it.each(['light', 'dark', 'linear'] as const)(
    'links the brand to /start with loop UTMs in the %s variant',
    variant => {
      render(
        <FooterBranding
          mark='brand'
          variant={variant}
          artistHandle='test-artist'
          showCTA={false}
        />
      );

      const link = screen.getByRole('link', { name: 'Powered by Jovie' });
      expect(link).toHaveAttribute('href', viaJovieFooterHref('test-artist'));
      expect(link).toHaveTextContent('Powered by Jovie');
      expect(link.querySelector('svg')).toBeNull();
      expect(screen.getAllByRole('link')).toHaveLength(1);
    }
  );

  it('keeps the brand link keyboard accessible', async () => {
    const user = userEvent.setup();
    render(<FooterBranding mark='brand' showCTA={false} />);

    await user.tab();

    expect(
      screen.getByRole('link', { name: 'Powered by Jovie' })
    ).toHaveFocus();
  });

  it('gives the brand link a real 44px hit box', () => {
    render(<FooterBranding mark='brand' showCTA={false} />);

    const link = screen.getByRole('link', { name: 'Powered by Jovie' });
    expect(link).toHaveClass('min-h-11');
    expect(link.className).not.toContain('before:h-11');
  });

  it('uses loop-tracked /start when there is no artist', () => {
    render(<FooterBranding mark='brand' />);

    expect(
      screen.getByRole('link', { name: 'Powered by Jovie' })
    ).toHaveAttribute('href', viaJovieFooterHref());
    expect(
      screen.getByRole('link', { name: 'Claim your handle' })
    ).toHaveAttribute('href', viaJovieFooterHref());
  });

  it('preserves artist attribution on the brand and claim links', () => {
    render(
      <FooterBranding
        mark='brand'
        variant='linear'
        artistHandle='test-artist'
      />
    );

    const tracked = viaJovieFooterHref('test-artist');
    expect(
      screen.getByRole('link', { name: 'Powered by Jovie' })
    ).toHaveAttribute('href', tracked);
    expect(
      screen.getByRole('link', { name: 'Claim your handle' })
    ).toHaveAttribute('href', tracked);
  });

  it('retains the default icon link and optional claim action', () => {
    render(<FooterBranding />);

    const home = viaJovieFooterHref();
    expect(
      screen.getByRole('link', { name: 'Powered by Jovie Home' })
    ).toHaveAttribute('href', home);
    expect(screen.queryByText('Powered by Jovie')).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Claim your handle' })
    ).toHaveAttribute('href', home);
  });

  it.each(['icon', 'wordmark', 'text'] as const)(
    'preserves the accessible home link for the %s mark',
    mark => {
      render(<FooterBranding mark={mark} size='sm' showCTA={false} />);

      expect(
        screen.getByRole('link', { name: 'Powered by Jovie Home' })
      ).toHaveAttribute('href', viaJovieFooterHref());
      expect(screen.queryByText('Powered by Jovie')).not.toBeInTheDocument();
      expect(screen.getAllByRole('link')).toHaveLength(1);
      if (mark === 'text') {
        expect(screen.getByRole('link')).toHaveTextContent(
          /Powered by\s*Jovie/
        );
      }
    }
  );

  it('does not force the text mark or claim link into capitals', () => {
    render(<FooterBranding mark='text' showCTA />);
    expect(
      screen.getByRole('link', { name: 'Claim your handle' })
    ).not.toHaveClass('uppercase');
    expect(
      screen.getByRole('link', { name: 'Powered by Jovie Home' })
    ).not.toHaveClass('uppercase');
  });

  it('keeps the claim-handle link a 24px+ touch target', () => {
    render(<FooterBranding mark='brand' />);

    const link = screen.getByRole('link', { name: 'Claim your handle' });
    expect(link).toHaveClass('py-1.5');
  });
});
