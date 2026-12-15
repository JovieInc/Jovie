import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JOVIE_ICON_PATH,
  JOVIE_ICON_VIEW_BOX,
} from '@/components/atoms/jovie-icon-path';
import { JOVIE_PATH, JOVIE_VIEWBOX } from '@/lib/brand/tokens';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { JovieMarkElectric } from './JovieMarkSpark';

vi.mock('@/lib/hooks/useReducedMotion', () => ({
  useReducedMotion: vi.fn(() => false),
}));

const { useReducedMotion } = await import('@/lib/hooks/useReducedMotion');

describe('JovieMarkElectric owner', () => {
  beforeEach(() => {
    vi.mocked(useReducedMotion).mockReturnValue(false);
  });

  it('renders the canonical Jovie mark SVG', () => {
    const { container } = render(<JovieMarkElectric />);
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
    const { container } = render(<JovieMarkElectric />);
    const wrapper = container.firstElementChild;
    expect(wrapper?.getAttribute('aria-hidden')).toBe('true');
  });

  it('renders the spark paths by default', () => {
    const { container } = render(<JovieMarkElectric />);
    const paths = container.querySelectorAll('path[stroke-dasharray]');
    expect(paths.length).toBe(2);
  });

  it('omits the spark paths when spark is false', () => {
    const { container } = render(<JovieMarkElectric spark={false} />);
    const paths = container.querySelectorAll('path[stroke-dasharray]');
    expect(paths.length).toBe(0);
  });

  it('can retain a static electric trace after the entrance animation', () => {
    const { container } = render(<JovieMarkElectric settledSpark />);
    const trace = container.querySelector(
      '[data-testid="jovie-mark-electric-settled-trace"]'
    );
    expect(trace).toHaveAttribute('stroke', 'var(--color-accent)');
    expect(trace).toHaveAttribute('stroke-dasharray', '62 938');
    expect(trace).toHaveAttribute('stroke-dashoffset', '-580');
  });

  it('omits the spark paths under prefers-reduced-motion', () => {
    vi.mocked(useReducedMotion).mockReturnValue(true);
    const { container } = render(<JovieMarkElectric />);
    const paths = container.querySelectorAll('path[stroke-dasharray]');
    expect(paths.length).toBe(0);
  });

  it('plays the electric spark intro animation exactly once', () => {
    const { container } = render(<JovieMarkElectric />);
    const sparkPaths = container.querySelectorAll('path[stroke-dasharray]');
    for (const path of sparkPaths) {
      expect(path.getAttribute('style')).toContain(
        'animation-iteration-count: 1'
      );
    }
  });

  it('uses a stable caller-provided id seed for SVG filters', () => {
    const { container } = render(<JovieMarkElectric idSeed='stable-logo' />);
    expect(container.querySelector('filter')?.getAttribute('id')).toBe(
      'jve-filter-stable-logo'
    );
    expect(
      container.querySelector('path[stroke-dasharray]')?.getAttribute('filter')
    ).toBe('url(#jve-filter-stable-logo)');
  });

  it('has no a11y violations as a decorative mark', async () => {
    const { container } = render(<JovieMarkElectric />);
    await expectNoA11yViolations(container);
  });
});
