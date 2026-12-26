import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FREE_FOREVER_LEAD } from '@/lib/billing/offer-truth';

const webRoot = path.resolve(__dirname, '../../..');
const pricingComponentPath =
  'components/marketing/homepage-v2/HomepageV2Ctas.tsx';
const cssPath = 'app/(home)/home.css';

const forbiddenPricingSourcePatterns = [
  /#[0-9a-fA-F]{3,8}/,
  /rgba?\(/,
  /hsla?\(/,
  /linear-gradient|radial-gradient/,
  /\b(?:bg|border|text|ring|shadow|rounded|h|w|max-w|min-h|tracking|leading|px|py|pt|pb|z)-\[/,
  /\btext-white(?:\/|\b)/,
  /\b(?:white|black|blue|violet|sky|cyan|pink|fuchsia|emerald|amber|orange|rose|red)-(?:[0-9]|\[|\/)/,
  /\bshadow-(?:sm|md|lg|xl|2xl|inner|\[)/,
  /\b(?:transition-all|transition-transform|hover:brightness|hover:scale|hover:translate|hover:-translate|group-hover:scale|group-hover:translate|group-hover:-translate)\b/,
] as const;

const forbiddenPricingCssPatterns = [
  /#[0-9a-fA-F]{3,8}/,
  /rgba?\(/,
  /hsla?\(/,
  /linear-gradient|radial-gradient/,
  /box-shadow:(?!\s*(?:none|var\())/,
  /letter-spacing:\s*-[^;]+/,
  /font-size:[^;]*vw/,
  /(?:background|color|border(?:-[^:]+)?|text-decoration-color):[^;]*(?<!-)\b(?:white|black)\b/,
] as const;

function extractPricingComponentSource(source: string): string {
  const start = source.indexOf('export function HomepageV2Pricing()');
  const end = source.indexOf('export function HomepageV2FinalCta(', start);

  expect(start, 'homepage pricing source exists').toBeGreaterThanOrEqual(0);
  expect(end, 'homepage pricing source is bounded').toBeGreaterThan(start);

  return source.slice(start, end);
}

function extractPricingCss(source: string): string {
  const start = source.indexOf('HOMEPAGE PRICING SYSTEM B START');
  const end = source.indexOf('HOMEPAGE PRICING SYSTEM B END', start);

  expect(start, 'mounted pricing CSS block exists').toBeGreaterThanOrEqual(0);
  expect(end, 'mounted pricing CSS block is bounded').toBeGreaterThan(start);

  return source.slice(start, end);
}

function extractFinalCtaComponentSource(source: string): string {
  const start = source.indexOf('export function HomepageV2FinalCta(');

  expect(start, 'homepage final CTA source exists').toBeGreaterThanOrEqual(0);

  return source.slice(start);
}

describe('mounted homepage pricing System B source contract', () => {
  it('keeps mounted pricing markup on named System B primitives', () => {
    const source = extractPricingComponentSource(
      readFileSync(path.join(webRoot, pricingComponentPath), 'utf8')
    );

    for (const pattern of forbiddenPricingSourcePatterns) {
      expect(source, `${pricingComponentPath} leaked ${pattern}`).not.toMatch(
        pattern
      );
    }

    // The homepage selects the Pro-emphasized state on the shared renderer and
    // scopes its System B treatment through wrapper classes that only home.css
    // (loaded under .home-viewport) styles.
    expect(source).toContain("data-testid='homepage-v2-pricing'");
    expect(source).toContain("variant='tier-cards-recommended'");
    expect(source).not.toContain('emphasizedPlanId');
    expect(source).toContain('homepage-pricing-shell');
    expect(source).toContain('homepage-pricing-copy');
    for (const className of [
      'system-b-mounted-home-pricing',
      'system-b-mounted-home-pricing-container',
      'system-b-mounted-home-pricing-shell',
      'system-b-mounted-home-pricing-copy',
      'system-b-mounted-home-pricing-plans',
    ]) {
      expect(source).toContain(className);
    }
  });

  it('derives the mounted pricing copy from the typed offer-truth module', () => {
    const source = extractPricingComponentSource(
      readFileSync(path.join(webRoot, pricingComponentPath), 'utf8')
    );

    // The mounted homepage pricing body resolves the public Pro claim through
    // the typed offer-truth module rather than restating hard-coded copy.
    expect(source).toContain("getPublicPriceClaim('pro')");
    expect(source).toContain('proClaim.priceLabel');
    expect(source).not.toContain('release tools');
    expect(source).not.toContain('limited access');

    // JOV-naming-sweep (2026-09-26): outside the artist ICP pages the product
    // is "your Jovie profile," never "artist profile" — guard against
    // regressing the mounted homepage pricing copy back to artist-only
    // wording.
    expect(source).toContain('FREE_FOREVER_LEAD');
    expect(FREE_FOREVER_LEAD).toBe('Jovie profiles are free forever.');
    expect(source).not.toContain('Artist profiles are free forever');

    // Canonical plan naming (JOV-7809): the mounted homepage names Artist
    // Presence, never the retired Artist Visibility Pro label.
    expect(source).toContain('Jovie Pro');
    expect(source).not.toContain('Artist Visibility Pro');
  });

  it('keeps mounted homepage CTA headings explicitly clamped', () => {
    const source = readFileSync(
      path.join(webRoot, pricingComponentPath),
      'utf8'
    );
    const terminalCtaSource = readFileSync(
      path.join(webRoot, 'components/site/MarketingTerminalCta.tsx'),
      'utf8'
    );

    // HomepageStoryHeader owns the mounted pricing/story headings.
    expect(source).toContain('homepage-story-heading line-clamp-2');
    // The mounted final CTA heading renders through MarketingTerminalCta.
    expect(terminalCtaSource).toContain('line-clamp-2');
    // Terminal CTA containers import the canonical owner directly instead of
    // cycling through the marketing barrel.
    expect(terminalCtaSource).toContain(
      "import { MarketingContainer } from '@/components/marketing/MarketingContainer';"
    );
    expect(terminalCtaSource).not.toMatch(
      /import \{ MarketingContainer \} from '@\/components\/marketing';/
    );
  });

  it('keeps mounted pricing CSS tokenized and stable', () => {
    const css = extractPricingCss(
      readFileSync(path.join(webRoot, cssPath), 'utf8')
    );

    for (const pattern of forbiddenPricingCssPatterns) {
      expect(css, `${cssPath} leaked ${pattern}`).not.toMatch(pattern);
    }

    // Homepage-only scoping so the shared /new route never picks these up.
    expect(css).toContain('.home-viewport .system-b-mounted-home-pricing');

    // Shared homepage grid column: canonical content max + page gutter.
    expect(css).toContain('var(--ds-public-content-max)');
    expect(css).toContain('var(--homepage-page-gutter)');
    expect(css).toContain('grid-column: 1 / -1;');

    expect(css).toContain('var(--system-b-bg-page)');
    expect(css).toContain('var(--system-b-bg-surface-0)');
    expect(css).toContain('var(--system-b-app-frame-seam)');
    expect(css).toContain('var(--color-text-primary-token)');
    expect(css).toContain('var(--color-text-secondary-token)');
    expect(css).toContain('var(--color-text-tertiary-token)');
    expect(css).toContain('var(--radius-xl)');
    expect(css).toContain('var(--radius-pill)');
    expect(css).toContain('var(--text-4xl)');
    expect(css).toContain('var(--text-lg)');
    expect(css).toContain('var(--text-sm)');
    expect(css).toContain('var(--text-xs)');
    expect(css).toContain('var(--space-');
    expect(css).toContain('box-shadow: none;');
    expect(css).toContain('letter-spacing: 0;');
    expect(css).toContain('@media (max-width: 767px)');
  });

  it('delegates the final CTA to the canonical terminal CTA owner', () => {
    const source = extractFinalCtaComponentSource(
      readFileSync(path.join(webRoot, pricingComponentPath), 'utf8')
    );

    expect(source).toContain('<MarketingTerminalCta');
    expect(source).toContain("variant='homepage-v2'");
    expect(source).toContain(
      'penContractId={MARKETING_PEN_CONTRACT_IDS.shell.footerCta}'
    );
    expect(source).toContain('testId={sectionTestId}');
    expect(source).toContain('sectionVariant={sectionVariant}');
    expect(source).toContain('headingTestId={headingTestId}');
    expect(source).toContain('actionTestId={actionTestId}');
    expect(source).not.toContain('<section');
  });
});
