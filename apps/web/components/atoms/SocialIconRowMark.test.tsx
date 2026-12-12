import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SocialIconRowMark } from './SocialIconRowMark';

describe('SocialIconRowMark', () => {
  it('renders Venmo with a square row mark instead of the wordmark dash', () => {
    const { container } = render(<SocialIconRowMark platform='venmo' />);
    const mark = screen.getByTestId('social-icon-row-mark');
    expect(mark).toHaveClass('h-5', 'w-5', 'rounded-md');
    expect(mark).toHaveStyle({ backgroundColor: '#008CFF' });

    const path = container.querySelector('path');
    expect(path?.getAttribute('d')).toMatch(/^M0 9\.969/);

    const svg = container.querySelector(
      '[data-testid="social-icon-row-mark"] svg'
    );
    expect(svg?.getAttribute('viewBox')).toBe('0 8 4.2 7');
    expect(svg?.getAttribute('class')).toContain('h-3.5');
  });

  it('returns nothing for platforms without a row mark', () => {
    const { container } = render(<SocialIconRowMark platform='spotify' />);
    expect(container).toBeEmptyDOMElement();
  });

  it('has no a11y violations as a decorative mark', async () => {
    const { container } = render(<SocialIconRowMark platform='venmo' />);
    await expectNoA11yViolations(container);
  });
});
