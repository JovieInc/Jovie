import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * (marketing)/not-found source contract.
 *
 * One public 404 (prod page reviewer, 2026-11-29): the marketing 404 renders
 * the shared NotFoundPageContent, the same design as app/not-found.tsx, inside
 * the (marketing) layout's canonical frame. It owns no chrome, no bespoke 404
 * numeral and no route-local visuals; the 404 primitives live in
 * ShellCtaButton.css (SYSTEM B ROOT NOT FOUND PRIMITIVES).
 */

const routeSource = 'app/(marketing)/not-found.tsx' as const;
const marketingCssPath =
  'components/marketing/artist-profile/ArtistProfileLandingPage.css' as const;

const forbiddenRouteVisualPatterns = [
  /style=\{/,
  /#[0-9a-fA-F]{3,8}/,
  /rgba?\(/,
  /hsla?\(/,
  /linear-gradient|radial-gradient/,
  /--linear-/,
  /\b(?:bg|border|text|ring|shadow|decoration)-\[/,
  /\b(?:rounded|text|h|w|max-w|min-h|tracking|leading|px|py|pt|pb|z)-\[/,
  /\bshadow-(?:sm|md|lg|xl|2xl|inner)\b/,
] as const;

describe('marketing not-found source contract', () => {
  it('renders the shared 404 design and no chrome of its own', () => {
    const source = readFileSync(resolve(process.cwd(), routeSource), 'utf8');

    for (const pattern of forbiddenRouteVisualPatterns) {
      expect(source, `${routeSource} matched ${pattern}`).not.toMatch(pattern);
    }

    expect(source).toContain('MarketingContainer');
    expect(source).toContain(
      "<NotFoundPageContent variant='generic' surface='root' />"
    );
    expect(source).toContain('ShellCtaButton.css');
    expect(source).not.toContain('PublicPageShell');
    expect(source).not.toContain('MarketingHeader');
    expect(source).not.toContain('MarketingFooter');
    expect(source).not.toContain('system-b-marketing-not-found');
  });

  it('keeps no bespoke marketing 404 primitives in the marketing stylesheet', () => {
    const css = readFileSync(resolve(process.cwd(), marketingCssPath), 'utf8');

    expect(css).not.toContain('system-b-marketing-not-found');
    expect(css).not.toContain('SYSTEM B MARKETING NOT-FOUND PRIMITIVES');
  });
});
