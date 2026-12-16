import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  JOVIE_ICON_PATH,
  JOVIE_ICON_VIEW_BOX,
} from '@/components/atoms/jovie-icon-path';
import { JOVIE_PATH, JOVIE_VIEWBOX } from '@/lib/brand/tokens';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { JovieMarkElectricArtwork } from './JovieMarkElectric';

describe('JovieMarkElectricArtwork', () => {
  it('renders the canonical Jovie mark SVG from its props alone', () => {
    const { container } = render(<JovieMarkElectricArtwork />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(JOVIE_ICON_PATH).toBe(JOVIE_PATH);
    expect(JOVIE_ICON_VIEW_BOX).toBe(
      `0 0 ${JOVIE_VIEWBOX.width} ${JOVIE_VIEWBOX.height}`
    );
    expect(svg?.getAttribute('viewBox')).toBe(JOVIE_ICON_VIEW_BOX);
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe(JOVIE_PATH);
  });

  it('is decorative — aria-hidden on the wrapper', () => {
    const { container } = render(<JovieMarkElectricArtwork />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe(
      'true'
    );
  });

  it('renders the spark paths only when showSpark is set', () => {
    const sparked = render(<JovieMarkElectricArtwork showSpark />);
    expect(
      sparked.container.querySelectorAll('path[stroke-dasharray]').length
    ).toBe(2);
    sparked.unmount();

    const staticMark = render(<JovieMarkElectricArtwork showSpark={false} />);
    expect(
      staticMark.container.querySelectorAll('path[stroke-dasharray]').length
    ).toBe(0);
  });

  it('can retain the settled electric trace without the spark', () => {
    const { container } = render(
      <JovieMarkElectricArtwork showSpark={false} settledSpark />
    );
    expect(
      container.querySelector(
        '[data-testid="jovie-mark-electric-settled-trace"]'
      )
    ).not.toBeNull();
  });

  it('wires the caller-provided id suffix into the filter and style ids', () => {
    const { container } = render(
      <JovieMarkElectricArtwork safeId='stable-logo' />
    );
    expect(container.querySelector('filter')?.getAttribute('id')).toBe(
      'jve-filter-stable-logo'
    );
    expect(container.querySelector('style')?.getAttribute('id')).toBe(
      'jve-style-stable-logo'
    );
    expect(
      container.querySelector('path[stroke-dasharray]')?.getAttribute('filter')
    ).toBe('url(#jve-filter-stable-logo)');
  });

  it('has no a11y violations as a decorative mark', async () => {
    const { container } = render(<JovieMarkElectricArtwork />);
    await expectNoA11yViolations(container);
  });
});
