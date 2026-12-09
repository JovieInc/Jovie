import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HomepageRound2Sections } from './HomepageRound2Sections';

vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, quality, loading, ...rest } = props;
    void fill;
    void priority;
    void quality;
    void loading;
    return <img alt='' {...rest} />;
  },
}));

describe('HomepageRound2Sections', () => {
  it('renders the five sections with registry-backed visuals', async () => {
    const { container } = render(<HomepageRound2Sections />);

    expect(
      screen.getByRole('heading', {
        level: 2,
        name: new RegExp(HOMEPAGE_ROUND2_COPY.everyRelease.headline),
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: HOMEPAGE_ROUND2_COPY.claim.headline,
      })
    ).toBeInTheDocument();

    const stack = screen.getByTestId('homepage-round2-sections');
    expect(within(stack).getAllByRole('img').length).toBeGreaterThanOrEqual(7);
    expect(screen.getByTestId('homepage-round2-claim-entry')).toHaveAttribute(
      'method',
      'get'
    );
    await expectNoA11yViolations(container);
  });
});
