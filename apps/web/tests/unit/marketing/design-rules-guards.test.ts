// @queue-drift-baseline {"baseline":"apps/web/tests/unit/marketing/brand-casing.baseline.json","semantic":"combine-safe"}
// @queue-drift-baseline {"baseline":"apps/web/tests/unit/marketing/cinematic-aspect.baseline.json","semantic":"combine-safe"}
// @queue-drift-baseline {"baseline":"apps/web/tests/unit/marketing/per-item-accent.baseline.json","semantic":"combine-safe"}
// @queue-drift-baseline {"baseline":"apps/web/tests/unit/marketing/split-text-layout.baseline.json","semantic":"combine-safe"}
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import { MARKETING_ROUTE_MANIFEST } from '@/data/marketing/routeManifest';
import {
  LOCKED_HOMEPAGE_H1,
  repoRootFromModule,
  tightenBaseline,
  type WarnBaseline,
} from './correction-guards';
import {
  COPY_BUDGET,
  checkCopyBudgets,
  collectClosingHeadlines,
  collectHeadlines,
  duplicateClosingHeadlines,
} from './design-rules-copy-guards';
import {
  DESIGN_RULE_ROOTS,
  FEATURE_HERO_CSS,
  FEATURE_HERO_FILE,
  FEATURE_HERO_VARIANT_IDS,
  findBrandCasing,
  findChromaticFills,
  findLightOnLight,
  findOffCinematicAspects,
  findPerItemAccents,
  findSmallFeatureHeroProduct,
  findSplitTextLayouts,
  hexChroma,
  isCinematicRatio,
  keysFor,
  listAccentFiles,
  listBrandCopyFiles,
  listDesignRuleFiles,
  mountsFeatureHero,
  parseAspect,
  SPLIT_LAYOUT_VARIANT_IDS,
  scanDesignRules,
  scanSplitTextLayouts,
  TEXT_COLUMN_VARIANT_IDS,
} from './design-rules-guards';

const repoRoot = repoRootFromModule();
const accentBaselinePath = path.join(
  __dirname,
  'per-item-accent.baseline.json'
);
const copyModules = import.meta.glob('../../../data/*Copy.ts', {
  eager: true,
}) as Record<string, Record<string, unknown>>;

describe('design rules: scan scope', () => {
  it('reads real marketing sources', () => {
    expect([...DESIGN_RULE_ROOTS]).toContain('apps/web/app/(home)');
    const files = listDesignRuleFiles(repoRoot);
    expect(files).toContain('apps/web/app/(home)/home.css');
    expect(files).toContain(
      'apps/web/components/homepage/HomepageEditorial.tsx'
    );
    expect(files.some(file => /\.(?:test|stories)\./u.test(file))).toBe(false);
    expect(listAccentFiles(repoRoot)).toContain(
      'apps/web/data/marketingShowcaseSpecCopy.ts'
    );
  });
});

describe('apple-neutral-color', () => {
  it('computes hex chroma', () => {
    expect(hexChroma('#fff')).toBe(0);
    expect(hexChroma('#0F1420')).toBe(17);
    expect(hexChroma('#3b82f6')).toBeGreaterThan(40);
  });

  it('flags chromatic fills but allows lines, dots, glows and neutrals', () => {
    const bad = findChromaticFills(
      "<div className='bg-blue-500 from-purple-600 hover:bg-pink-400' />",
      'a.tsx'
    );
    expect(bad.map(hit => hit.text)).toEqual([
      'bg-blue-500',
      'from-purple-600',
      'hover:bg-pink-400',
    ]);
    expect(
      findChromaticFills('.x{background:#3b82f6}', 'a.css').map(hit => hit.rule)
    ).toEqual(['chromatic-fill-hex']);
    expect(
      findChromaticFills(
        "<i className='size-1.5 rounded-full bg-emerald-400' /><b className='border-blue-500 ring-purple-400 shadow-pink-500 text-sky-300' />",
        'a.tsx'
      )
    ).toEqual([]);
    expect(
      findChromaticFills(
        '.x{background:radial-gradient(circle,#3b82f6,transparent)}.y{background:#0a0a0b}',
        'a.css'
      )
    ).toEqual([]);
  });

  it('marketing sources contain no chromatic fills', () => {
    expect(scanDesignRules(repoRoot, findChromaticFills)).toEqual([]);
  });
});

describe('text-contrast (composed light-on-light)', () => {
  it('flags near-white text on a near-white surface in one class string', () => {
    expect(
      findLightOnLight("<div className='bg-white text-[#F7F8F8]' />", 'a.tsx')
    ).toHaveLength(1);
    expect(
      findLightOnLight(
        "<div className='bg-white text-primary-token' />",
        'a.tsx'
      )
    ).toEqual([]);
    expect(
      findLightOnLight("<div className='bg-black text-white' />", 'a.tsx')
    ).toEqual([]);
  });

  it('marketing sources contain no light-on-light classes', () => {
    expect(scanDesignRules(repoRoot, findLightOnLight)).toEqual([]);
  });
});

describe('one-accent-per-section (ratcheted)', () => {
  it('flags per-item accent expressions and multi-hue accent maps', () => {
    expect(
      findPerItemAccents('<li data-accent={tile.accent} />', 'a.tsx').map(
        hit => hit.rule
      )
    ).toEqual(['data-accent-expression']);
    expect(
      findPerItemAccents("const t=[{accent:'blue'},{accent:'pink'}]", 'a.ts')
    ).toEqual([
      { file: 'a.ts', line: 1, rule: 'accent-map', text: 'blue,pink' },
    ]);
    expect(
      findPerItemAccents(
        "<s data-accent='ion' /> const t=[{accent:'blue'},{accent:'blue'}]",
        'a.ts'
      )
    ).toEqual([]);
  });

  it('never grows past the baseline', () => {
    const keys = keysFor(
      scanDesignRules(repoRoot, findPerItemAccents, listAccentFiles)
    );
    const baseline = JSON.parse(
      readFileSync(accentBaselinePath, 'utf8')
    ) as WarnBaseline;
    expect(baseline.count).toBe(baseline.violations.length);
    const next = tightenBaseline(baseline, keys);
    if (next.tightened) {
      writeFileSync(
        accentBaselinePath,
        `${JSON.stringify(next.baseline, null, 2)}\n`
      );
    }
    expect(next.added).toEqual([]);
  });
});

describe('concise-marketing-copy', () => {
  it('budgets headings at two lines and eyebrows at one', () => {
    expect(COPY_BUDGET).toEqual({ h1: 72, h2: 72, h3: 120, eyebrow: 28 });
    const violations = checkCopyBudgets({
      hero: { headline: 'x'.repeat(73), eyebrow: 'y'.repeat(29) },
      ok: { headline: 'Control how the world sees you.', eyebrow: 'Profiles' },
    });
    expect(violations.map(item => [item.path, item.kind])).toEqual([
      ['hero.headline', 'h1'],
      ['hero.eyebrow', 'eyebrow'],
    ]);
  });

  it('every marketing copy record stays inside the budget', () => {
    expect(Object.keys(copyModules).length).toBeGreaterThan(3);
    const violations = Object.entries(copyModules).flatMap(([file, mod]) =>
      checkCopyBudgets(mod, path.basename(file)).map(
        item => `${item.path} (${item.length}>${item.budget}): ${item.text}`
      )
    );
    expect(violations).toEqual([]);
  });
});

describe('homepage-h1-canonical', () => {
  it('keeps the exact locked H1 in the copy record and its source', () => {
    expect(HOMEPAGE_EDITORIAL_COPY.hero.headline).toBe(LOCKED_HOMEPAGE_H1);
    const source = readFileSync(
      path.join(repoRoot, 'apps/web/data/homepageEditorialCopy.ts'),
      'utf8'
    );
    expect(source).toContain(`headline: '${LOCKED_HOMEPAGE_H1}',`);
  });
});

describe('ASR-059 marketing visual language declarations', () => {
  it('declares a valid visual language on every registered route', () => {
    const languages = new Set(['precision', 'cinematic', 'mixed']);
    const invalidRoutes = MARKETING_ROUTE_MANIFEST.filter(
      entry => !languages.has(entry.visualLanguage)
    ).map(entry => entry.glob);
    expect(invalidRoutes).toEqual([]);
  });

  it('declares precision for the homepage', () => {
    const homepage = MARKETING_ROUTE_MANIFEST.find(entry => entry.url === '/');
    expect(homepage?.visualLanguage).toBe('precision');
  });
});

describe('cinematic-aspect-ratios (ratcheted)', () => {
  const aspectBaselinePath = path.join(
    __dirname,
    'cinematic-aspect.baseline.json'
  );

  it('accepts 2:1, 2.40:1 and 16:9 within 2% and rejects the rest', () => {
    expect(parseAspect('2 / 1')).toBe(2);
    expect(parseAspect('16_/_9')).toBeCloseTo(1.778, 3);
    expect(parseAspect('auto')).toBeNull();
    for (const ok of [
      '2 / 1',
      '2.4 / 1',
      '2.36 / 1',
      '16 / 9',
      '1.78',
      '2880 / 1440',
    ]) {
      expect(isCinematicRatio(parseAspect(ok) ?? 0), ok).toBe(true);
    }
    for (const bad of ['4 / 3', '1', '3 / 2', '2.2 / 1', '430 / 950']) {
      expect(isCinematicRatio(parseAspect(bad) ?? 0), bad).toBe(false);
    }
  });

  it('flags css, tailwind arbitrary and named aspects', () => {
    const hits = findOffCinematicAspects(
      ".a{aspect-ratio: 4 / 3}.b{aspect-ratio: 16 / 9}.c{aspect-ratio:auto}<i className='aspect-[3/2] aspect-video aspect-square' />",
      'a.tsx'
    );
    expect(hits.map(hit => hit.text)).toEqual(['4 / 3', '3/2', 'square']);
  });

  it('never grows past the baseline', () => {
    const keys = keysFor(scanDesignRules(repoRoot, findOffCinematicAspects));
    const baseline = JSON.parse(
      readFileSync(aspectBaselinePath, 'utf8')
    ) as WarnBaseline;
    expect(baseline.count).toBe(baseline.violations.length);
    const next = tightenBaseline(baseline, keys);
    if (next.tightened) {
      writeFileSync(
        aspectBaselinePath,
        `${JSON.stringify(next.baseline, null, 2)}\n`
      );
    }
    expect(next.added).toEqual([]);
  });
});

describe('no-repeated-closing-copy', () => {
  it('detects the same closing headline on two pages', () => {
    const entries = [
      ...collectClosingHeadlines(
        { closing: { headline: 'Give fans a link to your music.' } },
        'artists'
      ),
      ...collectClosingHeadlines(
        { claim: { headline: 'Give fans a link to your music' } },
        'smartLinks'
      ),
      ...collectClosingHeadlines(
        { hero: { headline: 'Give fans a link to your music.' } },
        'other'
      ),
    ];
    expect(entries).toHaveLength(2);
    expect(duplicateClosingHeadlines(entries)).toEqual([
      'give fans a link to your music <- artists, smartLinks',
    ]);
  });

  it('closing headlines are unique across marketing copy records', () => {
    const entries = Object.entries(copyModules).flatMap(([file, mod]) =>
      collectClosingHeadlines(mod, path.basename(file))
    );
    expect(entries.length).toBeGreaterThan(0);
    expect(duplicateClosingHeadlines(entries)).toEqual([]);
  });
});

describe('brand-name-casing (ratcheted)', () => {
  const brandBaselinePath = path.join(__dirname, 'brand-casing.baseline.json');

  it('flags JOVIE, prose jovie and uppercase-transformed Jovie', () => {
    const rules = (source: string) =>
      findBrandCasing(source, 'a.tsx').map(hit => hit.rule);
    expect(rules('<h1>Welcome to JOVIE</h1>')).toEqual(['brand-upper']);
    expect(rules('<p>Open jovie today</p>')).toEqual(['brand-lower']);
    expect(rules("const t = 'Welcome to jovie';")).toEqual(['brand-lower']);
    expect(
      rules("<span className='text-xs uppercase'>Jovie Pro</span>")
    ).toEqual(['brand-uppercase-transform']);
  });

  it('exempts code tokens, paths, packages and domains', () => {
    const source = [
      "import { x } from '@jovie/ui';",
      "const cli = 'jovie artist get';",
      "const schema = 'jovie-marketing-media-export/v1';",
      "const url = 'https://jov.ie/jovie';",
      "const env = 'JOVIE_API_KEY';",
      '<p>Jovie is a profile.</p>',
      "<span className='uppercase'>Pro plan</span>",
    ].join('\n');
    expect(findBrandCasing(source, 'a.tsx')).toEqual([]);
  });

  it('never grows past the baseline', () => {
    const keys = keysFor(
      scanDesignRules(repoRoot, findBrandCasing, listBrandCopyFiles)
    );
    const baseline = JSON.parse(
      readFileSync(brandBaselinePath, 'utf8')
    ) as WarnBaseline;
    expect(baseline.count).toBe(baseline.violations.length);
    const next = tightenBaseline(baseline, keys);
    if (next.tightened) {
      writeFileSync(
        brandBaselinePath,
        `${JSON.stringify(next.baseline, null, 2)}\n`
      );
    }
    expect(next.added).toEqual([]);
  });
});

describe('no-repeated-headlines', () => {
  it('detects a headline repeated on two sections', () => {
    const entries = collectHeadlines(
      {
        audience: { headline: 'Give fans a way back.' },
        closing: { headline: 'Give fans a way back' },
        hero: { headline: LOCKED_HOMEPAGE_H1 },
      },
      'page'
    );
    expect(duplicateClosingHeadlines(entries)).toEqual([
      'give fans a way back <- page:audience.headline, page:closing.headline',
    ]);
  });

  // Known repeats, grandfathered. Fixing one means deleting it from this list.
  const KNOWN_REPEATS = [
    'capture every listener <- artistNotificationsCopy.ts:ARTIST_NOTIFICATIONS_COPY.capture.headline, artistProfileCopy.ts:ARTIST_PROFILE_COPY.capture.headline',
    'make your work easy to find <- homepageEditorialCopy.ts:HOMEPAGE_EDITORIAL_COPY.hero.headline, homepageLaunchCopy.ts:HOMEPAGE_LAUNCH_COPY.hero.headline',
    'one name found everywhere <- homepageEditorialCopy.ts:HOMEPAGE_EDITORIAL_COPY.profile.headline, homepageRound2Copy.ts:HOMEPAGE_ROUND2_COPY.yourProfile.headline',
  ];

  it('no new headline repeats across or within marketing copy records', () => {
    const entries = Object.entries(copyModules).flatMap(([file, mod]) =>
      collectHeadlines(mod, path.basename(file))
    );
    expect(entries.length).toBeGreaterThan(5);
    expect(duplicateClosingHeadlines(entries)).toEqual(KNOWN_REPEATS);
  });
});

describe('no-split-text-layouts (ASR-070, ratcheted)', () => {
  const splitBaselinePath = path.join(
    __dirname,
    'split-text-layout.baseline.json'
  );

  it('reads split variants from the catalog, not a copied list', () => {
    expect(SPLIT_LAYOUT_VARIANT_IDS.has('split-screenshot-right')).toBe(true);
    expect(SPLIT_LAYOUT_VARIANT_IDS.has('centered-stage')).toBe(false);
  });

  it('flags the split shell, split stamps and split manifest bindings', () => {
    const source = [
      "<MarketingHero variant='split' sectionVariant='split-screenshot-right' />",
      "<section data-marketing-variant='split-claim-card' />",
      "<MarketingHero variant='centered' sectionVariant='centered-stage' />",
      "approvedVariantBinding('apps/web/a.tsx', 'hero', 'split-screenshot-right')",
      "approvedVariantBinding('apps/web/b.tsx', 'hero', 'centered-stage')",
      "// <MarketingHero variant='split' />",
    ].join('\n');
    expect(findSplitTextLayouts(source, 'a.tsx').map(hit => hit.text)).toEqual([
      "variant='split'",
      'split-screenshot-right',
      'split-claim-card',
      'apps/web/a.tsx split-screenshot-right',
    ]);
  });

  it('allows copy beside one large product through the shared feature hero', () => {
    expect(FEATURE_HERO_VARIANT_IDS).toEqual(
      new Set(['split-screenshot-right'])
    );
    const owner = 'apps/web/app/(marketing)/product/isrc/IsrcLanding.tsx';
    expect(
      mountsFeatureHero(
        "<ProductFeatureLanding slug='isrc' kind='panel' owner='x'>"
      )
    ).toBe(true);
    expect(mountsFeatureHero("<MarketingFeatureHero kind='wide' />")).toBe(
      false
    );
    const context = { featureHeroOwners: new Set([owner]) };
    expect(
      findSplitTextLayouts(
        `approvedVariantBinding('${owner}', 'hero', 'split-screenshot-right')`,
        'apps/web/data/marketing/routeManifest.ts',
        context
      )
    ).toEqual([]);
    expect(
      findSplitTextLayouts(
        "<MarketingHero sectionVariant='split-screenshot-right' />",
        FEATURE_HERO_FILE,
        context
      )
    ).toEqual([]);
  });

  it('still bans two columns of words, even through the feature hero', () => {
    expect(TEXT_COLUMN_VARIANT_IDS.has('split-claim-card')).toBe(true);
    const owner = 'apps/web/app/(marketing)/a/A.tsx';
    const context = { featureHeroOwners: new Set([owner]) };
    expect(
      findSplitTextLayouts(
        [
          "<MarketingHero variant='split' />",
          "<section data-marketing-variant='split-claim-card' />",
          `approvedVariantBinding('${owner}', 'hero', 'split-claim-card')`,
        ].join('\n'),
        FEATURE_HERO_FILE,
        context
      ).map(hit => hit.text)
    ).toEqual([
      "variant='split'",
      'split-claim-card',
      `${owner} split-claim-card`,
    ]);
  });

  it('bans a small product in half a screen', () => {
    const small = [
      '@media (min-width: 1024px) {',
      '  .marketing-feature-hero {',
      '    --feature-hero-panel-width: 30rem;',
      '    --feature-hero-panel-scale: 1;',
      '    --feature-hero-phone-width: 20rem;',
      '  }',
      '}',
    ].join('\n');
    expect(findSmallFeatureHeroProduct(small).map(hit => hit.text)).toEqual([
      'small product: --feature-hero-panel-width 30 < 43.75',
      'small product: --feature-hero-panel-scale 1 < 1.4',
      'small product: --feature-hero-phone-width 20 < 26.875',
    ]);
    const shipped = readFileSync(path.join(repoRoot, FEATURE_HERO_CSS), 'utf8');
    expect(findSmallFeatureHeroProduct(shipped)).toEqual([]);
  });

  it('keeps the feature pages and /smart-links on the shared hero', () => {
    const owned =
      /\(marketing\)\/(?:product\/(?:ProductFeatureLanding|[a-z-]+\/)|smart-links\/)/u;
    expect(
      scanSplitTextLayouts(repoRoot).filter(
        hit => owned.test(hit.file) || owned.test(hit.text)
      )
    ).toEqual([]);
  });

  it('never grows past the baseline', () => {
    const keys = keysFor(scanSplitTextLayouts(repoRoot));
    const baseline = JSON.parse(
      readFileSync(splitBaselinePath, 'utf8')
    ) as WarnBaseline;
    expect(baseline.count).toBe(baseline.violations.length);
    const next = tightenBaseline(baseline, keys);
    if (next.tightened) {
      writeFileSync(
        splitBaselinePath,
        `${JSON.stringify(next.baseline, null, 2)}\n`
      );
    }
    expect(next.added).toEqual([]);
  });
});
