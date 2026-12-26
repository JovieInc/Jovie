import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import BrandPage from '@/app/brand/page';
import { MARKETING_CTA_INTENTS } from '@/data/marketingCtaIntents';

describe('app/brand/page', () => {
  it('renders the hero headline and CTA pair', () => {
    render(<BrandPage />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /One loop\. Every release\./,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Download brand kit/ })
    ).toHaveAttribute('href', '#downloads');
    expect(
      screen.getByRole('link', { name: /View guidelines/ })
    ).toHaveAttribute('href', '#mark');
    expect(screen.getByRole('link', { name: /View guidelines/ })).toHaveClass(
      'system-b-brand-text-link'
    );
  });

  it('sells no pre-save, because Jovie runs none', () => {
    const { container } = render(<BrandPage />);
    // The one mention left lists the old tools, not ours.
    expect(container.textContent?.match(/pre-?saves?/giu)).toHaveLength(1);
  });

  it('renders all anchored sections in order', () => {
    const { container } = render(<BrandPage />);
    const expectedIds = [
      'hero',
      'thesis',
      'mark',
      'wordmark',
      'lockups',
      'usage',
      'color',
      'imagery',
      'type',
      'icons',
      'downloads',
    ];
    const sectionIds = Array.from(
      container.querySelectorAll('section[id]')
    ).map(s => s.id);
    expect(sectionIds).toEqual(expectedIds);
  });

  it('renders scene-first generated imagery guidance', () => {
    render(<BrandPage />);
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: /The camera finds the palette\./,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Jovie-owned generated imagery follows Scene Palette v1\./
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(/They are never recolored into brand harmony\./)
    ).toBeInTheDocument();
  });

  it('renders the brand@jov.ie contact line', () => {
    render(<BrandPage />);
    const mailto = screen.getByRole('link', { name: 'brand@jov.ie' });
    expect(mailto).toHaveAttribute('href', 'mailto:brand@jov.ie');
    expect(mailto).toHaveClass('system-b-brand-contact-link');
  });

  it('renders downloadable static asset links (no client-side PNG generation)', () => {
    const { container } = render(<BrandPage />);
    const downloadLinks = Array.from(
      container.querySelectorAll('section#downloads a[download]')
    );
    expect(downloadLinks.length).toBeGreaterThanOrEqual(5);
    for (const link of downloadLinks) {
      const href = link.getAttribute('href') ?? '';
      // Every download must resolve to a real static asset URL — never a
      // /api/ generator route or a blob: URL, both of which signal the canvas
      // SVG-to-PNG bug we explicitly avoided.
      expect(href.startsWith('/')).toBe(true);
      expect(href.startsWith('/api/')).toBe(false);
    }
  });

  // TRU-01 (prod audit 2026-11-28): /brand may only name what Jovie does.
  it('claims only capabilities Jovie has (no trial, campaigns or automation)', () => {
    const { container } = render(<BrandPage />);
    const text = container.textContent ?? '';
    expect(screen.queryByRole('link', { name: /free trial/i })).toBeNull();
    for (const claim of [
      /campaigns/i,
      /AI agents/i,
      /AI-powered/i,
      /\bfans?\b/i,
    ]) {
      expect(text).not.toMatch(claim);
    }
    expect(text).not.toMatch(/not another/i);
    expect(text).not.toContain('\u2014');
    expect(
      screen.getByRole('link', {
        name: MARKETING_CTA_INTENTS.claimProfile.label,
      })
    ).toHaveAttribute('href', '/start');
  });

  it('emits JSON-LD structured data', () => {
    const { container } = render(<BrandPage />);
    const ldScript = container.querySelector(
      'script[type="application/ld+json"]'
    );
    expect(ldScript).not.toBeNull();
    expect(ldScript?.textContent).toContain('"@type":"WebPage"');
    expect(ldScript?.textContent).toContain(
      '"Jovie Brand | Presence, relationships, and growth"'
    );
  });
});
