import { render, screen } from '@testing-library/react';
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

describe('HomepageRound2Sections certificate', () => {
  it('keeps copy launch-forward and free of step lists under claim', async () => {
    const { container } = render(<HomepageRound2Sections />);
    const bodyText = container.textContent ?? '';

    expect(bodyText).toContain('ready to launch');
    expect(bodyText.toLowerCase()).not.toContain('drop');
    expect(bodyText.toLowerCase()).not.toMatch(/\$\d/);
    expect(container.querySelector('.homepage-r2-steps')).toBeNull();
    expect(
      screen.getByRole('heading', {
        name: HOMEPAGE_ROUND2_COPY.claim.headline,
      })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
