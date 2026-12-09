import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOMEPAGE_ROUND2_COPY } from '@/data/homepageRound2Copy';

const cssPath = path.resolve(import.meta.dirname, 'homepage-round2.css');

describe('homepage round 2 viewport contract (390 + 1440)', () => {
  const css = readFileSync(cssPath, 'utf8');

  it('locks mobile spacing near 120px and shows two profile modules', () => {
    const mobile = css.slice(css.indexOf('@media (max-width: 767px)'));
    expect(mobile).toContain('--homepage-r2-section-space: 7.5rem');
    expect(mobile).toContain('flex: 0 0 44vw');
    expect(mobile).toContain('width: 160%');
  });

  it('expands the desktop grid from the 900px (1440 frame) breakpoint', () => {
    const desktop = css.slice(css.indexOf('@media (min-width: 900px)'));
    expect(desktop).toContain(
      'grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr)'
    );
    expect(desktop).toContain('overflow: visible');
  });

  it('keeps section body copy to one line per beat at 1440', () => {
    const bodies = [
      HOMEPAGE_ROUND2_COPY.everyRelease.body,
      HOMEPAGE_ROUND2_COPY.everyAsset.body,
      HOMEPAGE_ROUND2_COPY.askJovie.body,
      HOMEPAGE_ROUND2_COPY.yourProfile.body,
    ];
    for (const body of bodies) {
      expect(body).not.toMatch(/\n/);
      expect(body.length).toBeLessThanOrEqual(120);
    }
  });
});
