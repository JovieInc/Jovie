import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const pageSourcePath = 'app/(marketing)/download/page.tsx';
const designSystemPath = 'styles/design-system.css';

const forbiddenRouteVisualPatterns = [
  /#[0-9a-fA-F]{3,8}/,
  /rgba?\(/,
  /hsla?\(/,
  /linear-gradient|radial-gradient/,
  /\b(?:bg|border|text|ring|shadow|decoration)-\[/,
  /\b(?:rounded|text|h|w|max-w|min-h|tracking|leading|px|py|pt|pb|z)-\[/,
  /\b(?:emerald|fuchsia|amber|sky|indigo|orange|rose|cyan|violet|red|black|white)-(?:[0-9]|\[|\/)/,
  /system-b-download-/,
] as const;
const forbiddenImportedDecorationPatterns = [
  /\bhomepage-hero(?:-[\w-]+|__[\w-]+)?\b/,
] as const;
const forbiddenStaticBypassPatterns = [
  /fetchLatestDesktopRelease/,
  /@\/lib\/desktop\/github-releases/,
  /async\s+function\s+DownloadPage/,
] as const;
const requiredSharedPrimitives = [
  'MarketingContainer',
  'homepage-section-eyebrow',
  'MarketingPhoneImage',
  'marketing-type-section',
  'FaqSection',
] as const;
const currentProofScenarios = [
  'audience-overview-desktop',
  'audience-overview-mobile',
  'release-catalog-desktop',
  'release-catalog-mobile',
] as const;
const retiredProofScenarios = [
  'dashboard-releases-desktop',
  'dashboard-audience-desktop',
  'shell-v1-releases-desktop',
] as const;

describe('download page System B source contract', () => {
  it('keeps download page visuals on named System B primitives', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');

    for (const pattern of forbiddenRouteVisualPatterns) {
      expect(source, `${pageSourcePath} matched ${pattern}`).not.toMatch(
        pattern
      );
    }
  });

  it('reuses shared marketing primitives instead of a page CSS layer', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');
    for (const token of requiredSharedPrimitives) {
      expect(source, `missing shared primitive ${token}`).toContain(token);
    }
  });

  it('does not import homepage hero decoration into download', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');

    for (const pattern of forbiddenImportedDecorationPatterns) {
      expect(source, `${pageSourcePath} matched ${pattern}`).not.toMatch(
        pattern
      );
    }
  });

  it('keeps live desktop release lookup out of the static render path', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');

    for (const pattern of forbiddenStaticBypassPatterns) {
      expect(source, `${pageSourcePath} matched ${pattern}`).not.toMatch(
        pattern
      );
    }
  });

  it('describes the current public demo proof without authenticated detail claims', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');

    for (const scenario of currentProofScenarios) {
      expect(source).toContain(`'${scenario}'`);
    }
    for (const scenario of retiredProofScenarios) {
      expect(source).not.toContain(scenario);
    }
    expect(source).not.toMatch(/authenticated releases|release details/i);
  });

  it('lets platform titles wrap balanced without stranding a single word', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');
    const headings = [
      ...source.matchAll(
        /<h2\s+data-wrap='editorial-title'\s+className='([^']*)'/g
      ),
    ];

    expect(headings.length).toBeGreaterThan(0);
    for (const heading of headings) {
      expect(heading[1]).toContain('text-balance');
      expect(heading[1]).not.toMatch(/max-w-xs/);
    }
  });

  it('removes the page-scoped system-b-download CSS block', () => {
    const source = readFileSync(
      resolve(process.cwd(), designSystemPath),
      'utf8'
    );
    expect(source).not.toContain('system-b-download');
  });

  it('lights the hero focal from the shared layer with a reduced-motion-safe entrance', () => {
    const source = readFileSync(resolve(process.cwd(), pageSourcePath), 'utf8');
    const homeCss = readFileSync(
      resolve(process.cwd(), 'app/(home)/home.css'),
      'utf8'
    );

    // The page applies the shared lit-focal wash and the one entrance
    // moment to the hero focal column (class names only, no page CSS).
    expect(source).toContain('marketing-lit-focal');
    expect(source).toContain('marketing-lit-enter');

    // The shared layer owns the definitions, token-sourced (accent mix,
    // no raw hex) and pointer-transparent.
    expect(homeCss).toMatch(/\.marketing-lit-focal\s*\{/);
    expect(homeCss).toMatch(
      /color-mix\(in oklab, var\(--color-accent\) \d+%, transparent\)/
    );

    // One entrance moment: a single named keyframes pair, disabled under
    // reduced motion with the settled state.
    expect(homeCss).toMatch(/@keyframes marketing-lit-rise/);
    expect(homeCss).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.marketing-lit-enter\s*\{\s*animation: none;\s*\}\s*\}/
    );
  });
});
