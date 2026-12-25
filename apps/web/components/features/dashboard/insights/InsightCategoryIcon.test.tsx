import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { InsightCategory } from '@/types/insights';
import { InsightCategoryIcon } from './InsightCategoryIcon';

/**
 * JOV-17989: categories are peers, so every glyph is the same neutral token.
 * No category may carry an accent colour, inline or as a Tailwind class.
 */
const CATEGORIES: InsightCategory[] = [
  'geographic',
  'growth',
  'content',
  'revenue',
  'tour',
  'platform',
  'engagement',
  'timing',
];

const RAW_COLOR =
  /(?:text|bg|border)-(?:blue|emerald|yellow|amber|sky|orange|purple|pink|red|green|teal)-\d/;

describe('InsightCategoryIcon neutral glyphs', () => {
  it.each(CATEGORIES)('draws %s in the neutral tertiary token', category => {
    const { container } = render(<InsightCategoryIcon category={category} />);
    const chip = container.firstElementChild as HTMLElement;
    const icon = chip.querySelector('svg') as SVGElement;

    expect(chip.className).toContain('icon-glyph');
    expect(chip.className).not.toMatch(RAW_COLOR);
    expect(chip.getAttribute('style') ?? '').not.toContain('--color-accent-');
    expect(icon.getAttribute('class') ?? '').toContain('text-tertiary-token');
    expect(icon.getAttribute('style') ?? '').not.toContain('--color-accent-');
  });
});
