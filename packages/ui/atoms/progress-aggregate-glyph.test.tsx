import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../test-utils/a11y';
import { ProgressAggregateGlyph } from './progress-aggregate-glyph';

describe('ProgressAggregateGlyph', () => {
  it('exposes an accessible name and tabular fraction', () => {
    render(<ProgressAggregateGlyph completed={14} total={33} />);

    expect(screen.getByRole('img', { name: '14 of 33 complete' })).toBeTruthy();
    expect(screen.getByText('14/33')).toHaveClass('tabular-nums');
  });

  it('clamps out-of-range values and hides the fraction when asked', () => {
    const { queryByText } = render(
      <ProgressAggregateGlyph completed={40} total={33} showFraction={false} />
    );

    expect(screen.getByRole('img', { name: '40 of 33 complete' })).toBeTruthy();
    expect(queryByText('40/33')).toBeNull();
  });

  it('renders an empty arc when total is zero', () => {
    const { container } = render(
      <ProgressAggregateGlyph completed={0} total={0} />
    );
    expect(
      screen.getByRole('img', { name: '0 of 0 complete' })
    ).toBeInTheDocument();
    const arc = container.querySelector(
      'circle[stroke-linecap="round"]'
    ) as SVGCircleElement | null;
    expect(arc?.getAttribute('stroke-dasharray')?.startsWith('0 ')).toBe(true);
  });
});

describe('ProgressAggregateGlyph accessibility', () => {
  it('has no axe violations for rollup and ring-only variants', async () => {
    const { container } = render(
      <div>
        <ProgressAggregateGlyph completed={14} total={33} />
        <ProgressAggregateGlyph completed={0} total={8} showFraction={false} />
        <div dir='rtl' lang='ar'>
          <ProgressAggregateGlyph completed={2} total={5} />
        </div>
      </div>
    );

    await expectNoA11yViolations(container);
  });
});
