import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The pricing section rules are all zero-specificity :where() selectors, so
 * source order decides. The plans-section padding-top must come after every
 * section padding-block rule or it never applies (PR #23606 review).
 */
const css = readFileSync(
  resolve(
    process.cwd(),
    'components/marketing/artist-profile/ArtistProfileLandingPage.css'
  ),
  'utf8'
);

describe('pricing plans section padding', () => {
  it('declares the plans padding-top after the section padding-block rules', () => {
    const plansRule = css.lastIndexOf(
      ':where(.system-b-pricing-section--plans)'
    );
    const sectionRules = [
      ...css.matchAll(
        /:where\(\.system-b-pricing-section\),[^{]*\{[^}]*padding-block/g
      ),
    ].map(match => match.index ?? 0);

    expect(plansRule).toBeGreaterThan(-1);
    expect(sectionRules.length).toBeGreaterThan(0);
    expect(plansRule).toBeGreaterThan(Math.max(...sectionRules));
  });
});

describe('pricing plans separate cards', () => {
  it('separates the plan cards with space, never a divider line (ASR-051)', () => {
    const panel = css.match(
      /:where\(\.system-b-pricing-page \.marketing-pricing-plans\) \{([^}]*)\}/
    )?.[1];
    const card = css.match(
      /:where\(\.system-b-pricing-page \.marketing-pricing-plan-card\) \{([^}]*)\}/
    )?.[1];

    // JOV-17938: no joined panel, no 1px divider gap, no visible card border.
    expect(panel).toMatch(/gap: var\(--space-4\)/);
    expect(panel).not.toMatch(/gap: var\(--space-px\)/);
    expect(panel).not.toMatch(/border:/);
    expect(card).toMatch(/border: 1px solid transparent;/);
    expect(card).toMatch(/border-radius: var\(--radius-xl\);/);
  });
});
