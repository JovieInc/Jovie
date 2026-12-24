import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = path.resolve(__dirname, '../../..');
const repoRoot = path.resolve(webRoot, '../..');

describe('marketing H1 two-visual-line contract', () => {
  it('covers both public shells and every shared marketing hero owner', () => {
    const globals = readFileSync(path.join(webRoot, 'app/globals.css'), 'utf8');
    const posterHero = readFileSync(
      path.join(webRoot, 'components/marketing/MarketingPosterHero.tsx'),
      'utf8'
    );
    const marketingHero = readFileSync(
      path.join(webRoot, 'components/marketing/MarketingHero.tsx'),
      'utf8'
    );
    const appPlaywrightConfig = readFileSync(
      path.join(webRoot, 'playwright.config.ts'),
      'utf8'
    );
    const ciWorkflow = readFileSync(
      path.join(repoRoot, '.github/workflows/ci.yml'),
      'utf8'
    );
    const posterStories = readFileSync(
      path.join(
        webRoot,
        'components/marketing/MarketingPosterHero.stories.tsx'
      ),
      'utf8'
    );

    expect(globals).toMatch(
      /\.marketing-h1-max-two-lines,[\s\S]*?:where\(\.home-viewport, \.system-b-marketing\) :where\(h1:not\(\.sr-only\)\)[\s\S]*?max-block-size: calc\(2 \* 1lh \+ 0\.16em\);[\s\S]*?overflow: hidden;[\s\S]*?-webkit-line-clamp: 2;/
    );
    expect(globals).not.toContain(
      ':where(.home-viewport, .system-b-marketing) h1:not(.sr-only)'
    );
    // At 200% text or zoom on a phone the clamp lifts, so no word is hidden.
    expect(globals).toMatch(
      /@media \(min-width: 20em\) \{\s*\.marketing-h1-max-two-lines,/
    );
    // An unconditional line-clamp utility outranks the gated clamp and
    // hides words at 200% zoom again (JOV-18055).
    expect(posterHero).not.toMatch(
      /marketing-h1-max-two-lines[^']*line-clamp-2/
    );
    expect(marketingHero).not.toContain("'line-clamp-2'");
    expect(posterHero.match(/marketing-h1-max-two-lines/g)).toHaveLength(1);
    expect(marketingHero.match(/marketing-h1-max-two-lines/g)).toHaveLength(1);
    expect(posterHero).not.toContain('aria-label=');
    expect(posterHero).toContain("variant='unstyled'");
    expect(appPlaywrightConfig).toContain("'**/storybook-*.spec.ts'");
    expect(ciWorkflow).toContain('tests/e2e/storybook-marketing-h1.spec.ts');
    expect(posterStories).toContain('OverlongHeadline');
    expect(posterStories).not.toContain('Own your story');
  });

  it('does not land superseded Quiet-hero homepage copy', () => {
    const homepageCopy = readFileSync(
      path.join(webRoot, 'data/homepageLaunchCopy.ts'),
      'utf8'
    );
    expect(homepageCopy).not.toContain(
      'Own your story. Know your audience. Never lose a fan.'
    );
  });
});
