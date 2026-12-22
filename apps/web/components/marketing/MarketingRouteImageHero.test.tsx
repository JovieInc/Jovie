import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarketingRouteImageHero } from './MarketingRouteImageHero';

describe('MarketingRouteImageHero', () => {
  it('derives the hero test id and heading id from the route key', () => {
    render(
      <MarketingRouteImageHero
        id='developers'
        media={<img src='/images/hero/developers-hero.webp' alt='' />}
        accent='purple'
        eyebrow={
          <p className='text-sm font-medium text-tertiary-token'>Developers</p>
        }
        title='Jovie API for public profiles'
        lede='Read public profiles.'
      >
        <a href='/openapi.json'>Read the OpenAPI contract</a>
      </MarketingRouteImageHero>
    );

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Jovie API for public profiles',
    });
    expect(heading).toHaveAttribute('id', 'developers-hero-heading');
    expect(screen.getByTestId('developers-hero')).toBeInTheDocument();
    expect(screen.getByText('Developers')).toBeInTheDocument();
    expect(screen.getByText('Read public profiles.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Read the OpenAPI contract' })
    ).toHaveAttribute('href', '/openapi.json');
  });

  it('applies the requested accent', () => {
    const { container } = render(
      <MarketingRouteImageHero
        id='api-versioning'
        media={<img src='/images/hero/api-versioning-hero.webp' alt='' />}
        accent='pink'
        eyebrow={
          <p className='text-sm font-medium text-tertiary-token'>
            Public API policy
          </p>
        }
        title='API versioning and deprecation policy'
        lede='Lifecycle contract.'
      />
    );

    expect(
      container.querySelector('.marketing-route-hero__accent')
    ).toHaveClass('marketing-route-hero__accent--pink');
  });
});
