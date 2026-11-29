import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarketingSurfaceCard } from './MarketingSurfaceCard';

describe('MarketingSurfaceCard', () => {
  it('rounds framed content and keeps its labels and children available', () => {
    render(
      <MarketingSurfaceCard
        testId='card'
        variant='product-callout'
        label='Profile'
        stateLabel='Ready'
      >
        <p>Share one link</p>
      </MarketingSurfaceCard>
    );

    expect(screen.getByTestId('card')).toHaveClass(
      'marketing-rounded-frame',
      'border'
    );
    expect(screen.getByText('Profile')).toBeVisible();
    expect(screen.getByText('Ready')).toBeVisible();
    expect(screen.getByText('Share one link')).toBeVisible();
  });

  it('keeps full-bleed images inside the same rounded card without framed chrome', () => {
    render(
      <MarketingSurfaceCard
        testId='card'
        src='/preview.png'
        alt='Profile preview'
        className='w-full'
      />
    );

    expect(screen.getByTestId('card')).toHaveClass(
      'marketing-rounded-frame',
      'w-full'
    );
    expect(screen.getByTestId('card')).not.toHaveClass('border');
    expect(
      screen.getByRole('img', { name: 'Profile preview' }).parentElement
    ).toBe(screen.getByTestId('card'));
  });

  it('tints the teal glow with the Mint accent pack token', () => {
    const { container } = render(
      <MarketingSurfaceCard
        testId='card'
        variant='product-callout'
        glowTone='teal'
      >
        <p>Share one link</p>
      </MarketingSurfaceCard>
    );

    const glow = container.querySelector('[class*="radial-gradient"]');
    expect(glow?.getAttribute('class')).toContain('var(--noir-ion-mint)');
    expect(glow?.getAttribute('class')).not.toContain('--color-accent-teal');
  });
});
