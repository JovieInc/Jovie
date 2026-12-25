// The homepage hero's product (JOV-17979): one product per screen, in live
// code filled with the demo creator. Kept apart from homepage-contract so
// that file stays under the size limit.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HomepageStoryHero } from '@/components/homepage/HomepageEditorial';

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8');

describe('homepage hero product', () => {
  it('shows one product per screen in the hero, in live code', () => {
    const { container } = render(<HomepageStoryHero />);
    const hero = container.querySelector('.hv3-hero');
    // JOV-17979: the product is live code filled with the demo artist, not a
    // capture and not a drawing. Computers show the app (the Work table and
    // its release panel), phones show the artist's page, never both at once.
    expect(hero?.querySelector('[data-real-capture]')).toBeNull();
    expect(
      hero?.querySelector('.hv3-shot__mac [data-hero-product="workspace"]')
    ).not.toBeNull();
    expect(
      hero?.querySelector('.hv3-shot__phone [data-hero-product="artist-page"]')
    ).not.toBeNull();
    expect(
      container.querySelector('.hv3-rp, .hv3-insp, .hv3-pp, .hv3-palette')
    ).toBeNull();
    expect(hero?.querySelector('.hv3-callout')).toBeNull();
    // One light, one white button.
    expect(hero?.querySelectorAll('.hv3-hero__light')).toHaveLength(1);
    expect(hero?.querySelectorAll('.hv3-btn--primary')).toHaveLength(1);
    // Both frames keep a 1px edge and fall off into the black.
    const chapters = read('components/homepage/v3/chapters.css');
    expect(chapters).toMatch(
      /\.hv3-shot__mac,\s*\.hv3-shot__phone\s*\{[^}]*0 0 0 1px color-mix\(in srgb, var\(--hv3-light\) 8%, transparent\)/
    );
    expect(chapters).toMatch(
      /\.hv3-shot__mac,\s*\.hv3-shot__phone\s*\{\s*mask-image: linear-gradient\(/
    );
    // The phone frame is hidden on computers and the computer on phones.
    expect(chapters).toMatch(/\.hv3-shot__phone\s*\{\s*display: none;/);
    expect(read('components/homepage/v3/responsive.css')).toMatch(
      /@media \(max-width: 47\.9375rem\)\s*\{[^@]*\.hv3-shot__mac\s*\{\s*display: none;\s*\}\s*\.hv3-shot__phone\s*\{\s*display: block;/
    );
  });

  it('lifts the phone inside its stage without moving the copy or the stage foot', () => {
    // Tim, 2026-12-23: the phone was cropped too hard at the fold. The gap
    // under the buttons moves into the shot (margin + height stays 36.5rem),
    // and the phone keeps its 34rem height, so only the phone moves up.
    const css = read('components/homepage/v3/responsive.css');
    const phones = css.match(
      /@media \(max-width: 47\.9375rem\)\s*\{\s*\.hv3-shot\s*\{[^@]*/
    )?.[0];
    const shot = phones?.match(/\.hv3-shot\s*\{([^}]*)\}/)?.[1] ?? '';
    const height = Number(shot.match(/height: ([\d.]+)rem;/)?.[1]);
    const marginTop = Number(shot.match(/margin-top: ([\d.]+)rem;/)?.[1]);
    expect(height + marginTop).toBe(36.5);
    expect(marginTop).toBeLessThan(2.5);
    const phone = phones?.match(/\.hv3-shot__phone\s*\{([^}]*)\}/)?.[1] ?? '';
    const bottom = Number(phone.match(/bottom: ([\d.]+)rem;/)?.[1]);
    expect(height - bottom).toBe(34);
  });
});
