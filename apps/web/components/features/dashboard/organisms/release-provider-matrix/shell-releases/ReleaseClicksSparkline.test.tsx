import { METRIC_COLOR } from '@jovie/ui/charts/line-chart';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseClicksSparkline } from './ReleaseClicksSparkline';

describe('ReleaseClicksSparkline', () => {
  it('draws a 60x16 line in the click metric colour from a real series', () => {
    const { container } = render(
      <ReleaseClicksSparkline series={[1, 3, 2, 5, 4, 6, 8]} />
    );
    const svg = screen.getByTestId('shell-release-sparkline');
    expect(svg.getAttribute('width')).toBe('60');
    expect(svg.getAttribute('height')).toBe('16');
    expect(svg.querySelector('path')?.getAttribute('stroke')).toBe(
      METRIC_COLOR.clicks
    );
    expect(svg.querySelector('path')?.getAttribute('stroke-width')).toBe('1');
    expect(svg.querySelector('path')?.getAttribute('fill')).toBe('none');
    return expectNoA11yViolations(container);
  });

  it('renders nothing without a real series', () => {
    for (const series of [null, undefined, [], [0, 0, 0], [4]]) {
      const { container, unmount } = render(
        <ReleaseClicksSparkline series={series} />
      );
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});
