// The homepage hero's product (JOV-17979): one real screen per width.
// The hand-built Work table is gone. Computers show the release catalog.
// Phones show the demo creator's profile.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HomepageStoryHero } from '@/components/homepage/HomepageEditorial';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import {
  extractVisibleText,
  MIN_SERVER_RENDERED_WORDS,
} from '@/lib/seo/page-certification';

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8');

describe('homepage hero product', () => {
  it('server renders the product descriptions with their respective images', () => {
    const html = renderToStaticMarkup(<HomepageStoryHero />);
    const text = extractVisibleText(html);
    expect(text).toContain(HOMEPAGE_EDITORIAL_COPY.hero.windowLabel);
    expect(text).toContain(HOMEPAGE_EDITORIAL_COPY.hero.phoneWindowLabel);
    expect(text.split(/\s+/).length).toBeGreaterThanOrEqual(
      MIN_SERVER_RENDERED_WORDS
    );
  });

  it('shows one real screen per width and one claim button', () => {
    const { container } = render(<HomepageStoryHero />);
    const hero = container.querySelector('.hv3-hero');
    expect(
      hero?.querySelector('.hv3-shot__mac [data-real-capture="catalog"]')
    ).not.toBeNull();
    expect(
      hero?.querySelector(
        '.hv3-shot__phone [data-real-capture="profileRelease"]'
      )
    ).not.toBeNull();
    expect(hero?.querySelector('[data-hero-product]')).toBeNull();
    expect(hero?.querySelectorAll('.hv3-hero__light')).toHaveLength(1);
    expect(hero?.querySelectorAll('.hv3-btn--primary')).toHaveLength(1);
    expect(hero?.querySelector('.hv3-btn--ghost')).toBeNull();
    expect(hero).toHaveTextContent(HOMEPAGE_EDITORIAL_COPY.hero.subhead);
    expect(hero).toHaveTextContent(HOMEPAGE_EDITORIAL_COPY.hero.phoneSubhead);

    const chapters = read('components/homepage/v3/chapters.css');
    expect(chapters).toMatch(/\.hv3-shot__mac\s*\{[^}]*width: 77\.5rem;/);
    expect(chapters).toMatch(/\.hv3-shot\s*\{[^}]*top: 36\.125rem;/);
    expect(chapters).toMatch(/\.hv3-hero\s*\{[^}]*height: 56\.25rem;/);
    expect(chapters).toMatch(
      /\.hv3-shot__mac\s*\{[^}]*mask-image: linear-gradient\(/
    );
    expect(chapters).not.toMatch(/\.hv3-shot__phone\s*\{[^}]*mask-image:/);
    expect(chapters).toMatch(/\.hv3-shot__phone\s*\{\s*display: none;/);
    expect(chapters).toMatch(
      /\.hv3-hero \.hv3-btn--primary\s*\{[^}]*box-shadow: none;/
    );
    expect(chapters).toMatch(
      /\.hv3-hero \.marketing-hero-headline\s*\{[^}]*font-size: 4rem;/
    );

    const phones = read('components/homepage/v3/responsive.css');
    expect(phones).toMatch(
      /@media \(max-width: 47\.9375rem\)\s*\{[^@]*\.hv3-shot__mac\s*\{\s*display: none;\s*\}\s*\.hv3-shot__phone\s*\{\s*display: block;/
    );
    expect(phones).toMatch(/top: 29\.5rem;/);
    expect(phones).toMatch(/width: 20\.625rem;/);
    expect(chapters).toContain(
      'border-radius: var(--phone-radius) var(--phone-radius) 0 0'
    );
    expect(phones).toContain('border-bottom: 0');
    expect(phones).toContain('mask-image: linear-gradient(');
    expect(phones).toContain('top: -1.25rem');
    expect(chapters).toContain('padding-block-end: 0.16em');
    expect(phones).toMatch(/font-size: 2\.375rem;/);
    expect(phones).toMatch(
      /\.hv3-hero \.marketing-hero-subtitle\s*\{[^}]*font-size: 1rem;/
    );
  });
});
