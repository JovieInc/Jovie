import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MarketingSurfaceCard } from './MarketingSurfaceCard';

describe('MarketingSurfaceCard certificate', () => {
  it('has no axe violations as a labeled framed surface', async () => {
    const { container } = render(
      <MarketingSurfaceCard
        variant='panel'
        chrome='framed'
        label='Profile'
        stateLabel='Ready'
      >
        <p>Share one link</p>
      </MarketingSurfaceCard>
    );

    expect(screen.getByText('Profile')).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('has no axe violations with an empty surface', async () => {
    const { container } = render(
      <MarketingSurfaceCard variant='phone-inset' aspectRatio='9 / 16' />
    );

    await expectNoA11yViolations(container);
  });
});
