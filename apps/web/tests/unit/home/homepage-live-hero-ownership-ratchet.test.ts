import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = path.resolve(__dirname, '../../..');

/** Live `/` must mount exactly one hero implementation. */
const LIVE_HERO_PATHS = [
  'app/(home)/page.tsx',
  'components/homepage/HomepageSpecSections.tsx',
] as const;

const FORBIDDEN_ALTERNATE_HERO_IMPORTS = [
  'HomepageEditorialHero',
  'HomepagePosterHero',
  'MarketingPosterHero',
  'HomepageHeroLight',
  'HomepageHeroCanvas',
] as const;

const DEPRECATED_HERO_MODULES = [
  'components/homepage/HomepageEditorialHero.tsx',
  'components/homepage/HomepagePosterHero.tsx',
  'components/homepage/hero-light/HomepageHeroLight.tsx',
] as const;

function read(relativePath: string): string {
  return readFileSync(path.join(webRoot, relativePath), 'utf8');
}

describe('homepage live hero ownership ratchet', () => {
  it('mounts only HomepageStoryHero on the live homepage route chain', () => {
    for (const file of LIVE_HERO_PATHS) {
      const source = read(file);
      for (const symbol of FORBIDDEN_ALTERNATE_HERO_IMPORTS) {
        expect(source, `${file} must not reference ${symbol}`).not.toContain(
          symbol
        );
      }
    }

    const renderer = read('components/homepage/HomepageSpecSections.tsx');
    expect(renderer).toContain('HomepageStoryHero');
    expect(renderer.split('<HomepageStoryHero').length - 1).toBe(1);
  });

  it('marks superseded homepage hero entrypoints as deprecated in source', () => {
    for (const file of DEPRECATED_HERO_MODULES) {
      const head = read(file).slice(0, 400);
      expect(head, `${file} should declare @deprecated`).toMatch(/@deprecated/);
    }
  });
});
