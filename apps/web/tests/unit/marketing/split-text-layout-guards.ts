// ASR-070 scanner (JOV-17951): no two columns of words, no small product
// lost in half a screen. Sync filesystem reads stay under tests/ (JOV-INV-031).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MARKETING_SECTIONS } from '@/data/marketing/sections';
import { type CorrectionHit, stripComments } from './correction-guards';
import {
  lineAt,
  listDesignRuleFiles,
  scanDesignRules,
} from './design-rules-guards';

// ------------------------------------------------------- no-split-text-layouts

/** Every catalog variant that sets text beside media in two columns. */
export const SPLIT_LAYOUT_VARIANT_IDS: ReadonlySet<string> = new Set(
  MARKETING_SECTIONS.flatMap(section =>
    section.variants
      .filter(variant => variant.layout === 'split')
      .map(variant => variant.id)
  )
);

/** Split variants with no media: two columns of words. Never allowed. */
export const TEXT_COLUMN_VARIANT_IDS: ReadonlySet<string> = new Set(
  MARKETING_SECTIONS.flatMap(section =>
    section.variants
      .filter(variant => variant.layout === 'split' && variant.media === 'none')
      .map(variant => variant.id)
  )
);

/**
 * The hero variants the shared feature hero stamps for its phone and panel
 * kinds (JOV-17951): copy beside one large real product, held at its size
 * by MarketingFeatureHero.css.
 */
export const FEATURE_HERO_VARIANT_IDS: ReadonlySet<string> = new Set(
  (MARKETING_SECTIONS.find(section => section.id === 'hero')?.variants ?? [])
    .filter(
      variant => variant.layout === 'split' && variant.media === 'screenshot'
    )
    .map(variant => variant.id)
);

export const FEATURE_HERO_FILE =
  'apps/web/components/marketing/MarketingFeatureHero.tsx';
export const FEATURE_HERO_CSS =
  'apps/web/components/marketing/MarketingFeatureHero.css';

/** Smallest product the feature hero may show at 1440: 700px panel, 430px phone. */
export const FEATURE_HERO_MIN_PANEL_REM = 43.75;
export const FEATURE_HERO_MIN_PANEL_SCALE = 1.4;
export const FEATURE_HERO_MIN_PHONE_REM = 26.875;

const SPLIT_SHELL = /\bvariant=\{?\s*(['"])split\1/gu;
const VARIANT_STAMP =
  /\b(?:sectionVariant|data-marketing-variant)=\{?\s*(['"])([a-z0-9-]+)\1/gu;
const MANIFEST_BINDING =
  /approvedVariantBinding\(\s*(['"])([^'"]+)\1,\s*(['"])[a-z-]+\3,\s*(['"])([a-z0-9-]+)\4/gu;
const FEATURE_HERO_MOUNT =
  /<(?:MarketingFeatureHero|ProductFeatureLanding)\b[^>]*?\bkind=(['"])(?:phone|panel)\1/su;

export interface SplitLayoutContext {
  /** Files that mount the shared feature hero with the phone or panel kind. */
  readonly featureHeroOwners: ReadonlySet<string>;
}

/** True when the source mounts the shared feature hero as phone or panel. */
export function mountsFeatureHero(source: string): boolean {
  return FEATURE_HERO_MOUNT.test(stripComments(source));
}

/**
 * ASR-070, narrowed (JOV-17951, Tim 2026-12-23): bans two columns of words
 * and a small product lost in half a screen; allows copy beside one large
 * real product through the shared feature hero.
 *
 * - Two columns of words: the split hero shell and every split variant with
 *   no media fail everywhere.
 * - A product beside copy fails unless the shared feature hero renders it:
 *   its own stamp, or a manifest binding whose owner mounts it as phone or
 *   panel. Its stylesheet must hold the product at full size (see
 *   findSmallFeatureHeroProduct).
 */
export function findSplitTextLayouts(
  source: string,
  file: string,
  context: SplitLayoutContext = { featureHeroOwners: new Set() }
): CorrectionHit[] {
  const code = stripComments(source);
  const hits: CorrectionHit[] = [];
  const add = (index: number, text: string) =>
    hits.push({
      file,
      line: lineAt(code, index),
      rule: 'split-text-layout',
      text,
    });
  const allowed = (id: string, owner: string) =>
    !TEXT_COLUMN_VARIANT_IDS.has(id) &&
    FEATURE_HERO_VARIANT_IDS.has(id) &&
    (owner === FEATURE_HERO_FILE || context.featureHeroOwners.has(owner));
  for (const match of code.matchAll(SPLIT_SHELL)) {
    add(match.index ?? 0, "variant='split'");
  }
  for (const match of code.matchAll(VARIANT_STAMP)) {
    const id = match[2] ?? '';
    if (SPLIT_LAYOUT_VARIANT_IDS.has(id) && !allowed(id, file)) {
      add(match.index ?? 0, id);
    }
  }
  for (const match of code.matchAll(MANIFEST_BINDING)) {
    const owner = match[2] ?? '';
    const id = match[5] ?? '';
    if (SPLIT_LAYOUT_VARIANT_IDS.has(id) && !allowed(id, owner)) {
      add(match.index ?? 0, `${owner} ${id}`);
    }
  }
  return hits;
}

const DESKTOP_BLOCK = /@media\s*\(min-width:\s*1024px\)\s*\{([\s\S]*?)\n\}/u;

function remToken(css: string, name: string): number | null {
  const match = new RegExp(`${name}:\\s*([0-9.]+)(rem)?;`, 'u').exec(css);
  return match ? Number(match[1]) : null;
}

/**
 * The "small product lost in half a screen" half of ASR-070: the shared
 * feature hero must show the panel at 700px or more, scaled 1.4 times as
 * one piece, and the phone at 430px or more, at desktop widths.
 */
export function findSmallFeatureHeroProduct(
  css: string,
  file: string = FEATURE_HERO_CSS
): CorrectionHit[] {
  const desktop = DESKTOP_BLOCK.exec(stripComments(css))?.[1] ?? '';
  const hits: CorrectionHit[] = [];
  const check = (name: string, min: number) => {
    const value = remToken(desktop, name);
    if (value === null || value < min) {
      hits.push({
        file,
        line: 1,
        rule: 'split-text-layout',
        text: `small product: ${name} ${value ?? 'missing'} < ${min}`,
      });
    }
  };
  check('--feature-hero-panel-width', FEATURE_HERO_MIN_PANEL_REM);
  check('--feature-hero-panel-scale', FEATURE_HERO_MIN_PANEL_SCALE);
  check('--feature-hero-phone-width', FEATURE_HERO_MIN_PHONE_REM);
  return hits;
}

export function listSplitLayoutFiles(repoRoot: string): string[] {
  return [
    ...new Set([
      ...listDesignRuleFiles(repoRoot),
      'apps/web/data/marketing/routeManifest.ts',
    ]),
  ].sort();
}

/** Scans the repo for ASR-070, with the feature hero owners resolved. */
export function scanSplitTextLayouts(repoRoot: string): CorrectionHit[] {
  const files = listSplitLayoutFiles(repoRoot);
  const featureHeroOwners = new Set(
    files.filter(file =>
      mountsFeatureHero(readFileSync(resolve(repoRoot, file), 'utf8'))
    )
  );
  const css = readFileSync(resolve(repoRoot, FEATURE_HERO_CSS), 'utf8');
  return [
    ...scanDesignRules(
      repoRoot,
      (source, file) =>
        findSplitTextLayouts(source, file, { featureHeroOwners }),
      () => files
    ),
    ...findSmallFeatureHeroProduct(css),
  ];
}
