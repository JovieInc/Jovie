// Test-only scanners for Tim's founder-global marketing design rules
// (design-learning-ledger entries concise-marketing-copy, apple-neutral-color,
// no-grid-lines). Sync filesystem reads stay under tests/ (JOV-INV-031).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { MARKETING_SECTIONS } from '@/data/marketing/sections';
import {
  type CorrectionHit,
  keysFor,
  stripComments,
} from './correction-guards';

export const DESIGN_RULE_ROOTS = [
  'apps/web/app/(home)',
  'apps/web/app/(marketing)',
  'apps/web/components/homepage',
  'apps/web/components/marketing',
  'apps/web/components/site',
] as const;

const SOURCE_EXT = /\.(?:tsx?|css)$/u;
const SKIP_FILE = /\.(?:test|spec|stories)\.|\.d\.ts$/u;
const SKIP_DIR = new Set([
  'node_modules',
  '.next',
  'generated',
  '__snapshots__',
]);

export function listDesignRuleFiles(repoRoot: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      const stats = statSync(full);
      if (stats.isDirectory()) {
        if (!SKIP_DIR.has(name)) walk(full);
      } else if (SOURCE_EXT.test(name) && !SKIP_FILE.test(name)) {
        out.push(relative(repoRoot, full).split('\\').join('/'));
      }
    }
  };
  for (const root of DESIGN_RULE_ROOTS) {
    const absolute = resolve(repoRoot, root);
    if (statSync(absolute, { throwIfNoEntry: false })?.isDirectory()) {
      walk(absolute);
    }
  }
  return out.sort();
}

function lineAt(source: string, index: number): number {
  return source.slice(0, index).split('\n').length;
}

function clip(text: string): string {
  return text.replace(/\s+/gu, ' ').trim().slice(0, 90);
}

// ------------------------------------------------------------ apple-neutral-color

const CHROMATIC =
  'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
// Fills only: bg-* and gradient stops. border/ring/outline/shadow/text/fill
// utilities stay legal (thin lines, edges, dots, glows).
const CHROMATIC_FILL = new RegExp(
  `(?<![\\w-])((?:[a-z-]+:)*(?:bg|from|via|to)-(?:${CHROMATIC})-\\d{2,3}(?:/\\d+)?)(?![\\w-])`,
  'gu'
);
// A utility string that also sizes the element as a dot or hairline is allowed.
const SMALL_ELEMENT =
  /(?<![\w-])(?:size-(?:0\.5|1|1\.5|2|2\.5|3)|h-(?:px|0\.5|1|1\.5)|w-(?:px|0\.5|1|1\.5))(?![\w-])/u;
const RAW_FILL_HEX =
  /(?:bg-\[|(?<![\w-])background(?:-color|-image)?\s*:\s*)([^;\]}\n]*?)(#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b)/gu;

export function hexChroma(hex: string): number {
  const raw = hex.replace('#', '');
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map(char => char + char)
          .join('')
      : raw;
  const channels = [0, 2, 4].map(offset =>
    Number.parseInt(full.slice(offset, offset + 2), 16)
  );
  return Math.max(...channels) - Math.min(...channels);
}

function enclosingString(code: string, index: number): string {
  const start = Math.max(
    code.lastIndexOf("'", index),
    code.lastIndexOf('"', index),
    code.lastIndexOf('`', index)
  );
  const ends = ["'", '"', '`']
    .map(quote => code.indexOf(quote, index))
    .filter(position => position !== -1);
  const end = ends.length ? Math.min(...ends) : code.length;
  return code.slice(start + 1, end);
}

export function findChromaticFills(
  source: string,
  file: string
): CorrectionHit[] {
  const code = stripComments(source);
  const hits: CorrectionHit[] = [];
  for (const match of code.matchAll(CHROMATIC_FILL)) {
    const index = match.index ?? 0;
    if (SMALL_ELEMENT.test(enclosingString(code, index))) continue;
    hits.push({
      file,
      line: lineAt(code, index),
      rule: 'chromatic-fill-utility',
      text: match[1] ?? '',
    });
  }
  for (const match of code.matchAll(RAW_FILL_HEX)) {
    const index = match.index ?? 0;
    const hex = match[2] ?? '';
    // Radial gradients are glows; only solid and linear/conic fills count.
    if (/radial-gradient/u.test(match[0])) continue;
    if (hexChroma(hex) <= 40) continue;
    if (SMALL_ELEMENT.test(enclosingString(code, index))) continue;
    hits.push({
      file,
      line: lineAt(code, index),
      rule: 'chromatic-fill-hex',
      text: clip(match[0]),
    });
  }
  return hits.sort((a, b) => a.line - b.line);
}

// ------------------------------------------------------- one-accent-per-section

const ACCENT_NAME = /\baccent\s*:\s*['"]([a-z]+)['"]/gu;
const DATA_ACCENT_EXPRESSION = /data-accent=\{(?!\s*['"`])[^}]+\}/gu;

/**
 * Per-item accent hues are banned: sibling cards in one section share one
 * accent. Flags (a) `data-accent={expression}` (an accent computed per item)
 * and (b) a source file whose records carry two or more distinct
 * `accent: '<hue>'` literals.
 */
export function findPerItemAccents(
  source: string,
  file: string
): CorrectionHit[] {
  const code = stripComments(source);
  const hits: CorrectionHit[] = [];
  for (const match of code.matchAll(DATA_ACCENT_EXPRESSION)) {
    hits.push({
      file,
      line: lineAt(code, match.index ?? 0),
      rule: 'data-accent-expression',
      text: clip(match[0]),
    });
  }
  const hues = [...code.matchAll(ACCENT_NAME)].map(match => match[1] ?? '');
  const distinct = [...new Set(hues)].sort();
  if (distinct.length > 1) {
    hits.push({ file, line: 1, rule: 'accent-map', text: distinct.join(',') });
  }
  return hits.sort((a, b) => a.line - b.line);
}

// ------------------------------------------------------------- text-contrast

const LIGHT_SURFACE =
  /(?<![\w-])(?:bg-white|bg-paper|bg-\[#(?:fff|ffffff|f[5-9a-f][0-9a-f]{4})\])(?![\w/-])/iu;
const LIGHT_TEXT =
  /(?<![\w-])(?:text-white|text-\[#(?:fff|ffffff|f[5-9a-f][0-9a-f]{4})\])(?![\w-])/iu;

/**
 * Light-on-light: one class string that sets both a near-white surface and
 * near-white text. Token pairs are covered by lib/a11y-gates/contrast-matrix;
 * this catches the composed case (Smart Links glance cards, 2026-12-05).
 */
export function findLightOnLight(
  source: string,
  file: string
): CorrectionHit[] {
  const code = stripComments(source);
  const hits: CorrectionHit[] = [];
  for (const match of code.matchAll(/(['"`])((?:(?!\1)[^\n])*)\1/gu)) {
    const value = match[2] ?? '';
    if (LIGHT_SURFACE.test(value) && LIGHT_TEXT.test(value)) {
      hits.push({
        file,
        line: lineAt(code, match.index ?? 0),
        rule: 'light-on-light',
        text: clip(value),
      });
    }
  }
  return hits;
}

// -------------------------------------------------------- cinematic-aspect-ratios

/** Allowed media aspects: 2:1, 2.40:1, and 16:9 as the fallback (tolerance +-2%). */
export const CINEMATIC_RATIOS = Object.freeze([2, 2.4, 16 / 9]);
const ASPECT_TOLERANCE = 0.02;
const CSS_ASPECT = /aspect-ratio\s*:\s*([^;}\n]+)/gu;
const TAILWIND_ASPECT =
  /(?<![\w-])aspect-(?:\[([^\]]+)\]|(square|video))(?![\w-])/gu;

export function parseAspect(raw: string): number | null {
  const value = raw
    .trim()
    .replace(/_/gu, ' ')
    .replace(/!important/u, '')
    .trim();
  if (value === 'square') return 1;
  if (value === 'video') return 16 / 9;
  const match = /^(\d+(?:\.\d+)?)\s*(?:\/\s*(\d+(?:\.\d+)?))?$/u.exec(value);
  if (!match) return null;
  const width = Number(match[1]);
  const height = match[2] === undefined ? 1 : Number(match[2]);
  return height > 0 ? width / height : null;
}

export function isCinematicRatio(ratio: number): boolean {
  return CINEMATIC_RATIOS.some(
    allowed => Math.abs(ratio - allowed) / allowed <= ASPECT_TOLERANCE
  );
}

/**
 * Declared media aspects must be 2:1, 2.40:1 or 16:9. Non-numeric values
 * (auto, inherit, var(), calc) cannot be judged statically and are skipped.
 * next/image width/height props are not scanned: the rendered aspect is also
 * asserted in the Pen lint.
 */
export function findOffCinematicAspects(
  source: string,
  file: string
): CorrectionHit[] {
  const code = stripComments(source);
  const hits: CorrectionHit[] = [];
  const check = (raw: string, index: number) => {
    const ratio = parseAspect(raw);
    if (ratio === null || isCinematicRatio(ratio)) return;
    hits.push({
      file,
      line: lineAt(code, index),
      rule: 'off-cinematic-aspect',
      text: raw.trim().replace(/\s+/gu, ' '),
    });
  };
  for (const match of code.matchAll(CSS_ASPECT)) {
    check(match[1] ?? '', match.index ?? 0);
  }
  for (const match of code.matchAll(TAILWIND_ASPECT)) {
    check(match[1] ?? match[2] ?? '', match.index ?? 0);
  }
  return hits.sort((a, b) => a.line - b.line);
}

export const ACCENT_EXTRA_FILE =
  /^apps\/web\/data\/[^/]*(?:marketing|homepage|showcase)[^/]*\.ts$/iu;

export function listAccentFiles(repoRoot: string): string[] {
  const dataDir = resolve(repoRoot, 'apps/web/data');
  const extra = readdirSync(dataDir)
    .map(name => `apps/web/data/${name}`)
    .filter(file => ACCENT_EXTRA_FILE.test(file) && !SKIP_FILE.test(file));
  return [...new Set([...listDesignRuleFiles(repoRoot), ...extra])].sort();
}

export function scanDesignRules(
  repoRoot: string,
  find: (source: string, file: string) => readonly CorrectionHit[],
  list: (root: string) => string[] = listDesignRuleFiles
): CorrectionHit[] {
  return list(repoRoot).flatMap(file =>
    find(readFileSync(resolve(repoRoot, file), 'utf8'), file)
  );
}

export { keysFor };

// ----------------------------------------------------------- brand-name-casing

const JSX_TEXT_NODE = />([^<>{}]*[A-Za-z][^<>{}]*)</gu;
const STRING_LITERAL = /(['"`])((?:(?!\1)[^\n\\]|\\.)*)\1/gu;
const UPPER_JOVIE = /(?<![\w@/.:-])JOVIE(?![\w/.:-])/gu;
// Lowercase "jovie" is prose only when it stands alone: not a path, package,
// domain, CLI/identifier token, or adjacent to punctuation that makes it code.
const CLI_SUBCOMMAND =
  'artist|profile|api|docs|mcp|init|skills?|login|logout|auth|releases?|links?|link|music|whoami|help|version|doctor|config|agent|-';
const LOWER_JOVIE = new RegExp(
  `(?<![\\w@/.:$_\`-])jovie(?![\\w/.:_\`-])(?!\\s+(?:${CLI_SUBCOMMAND}))`,
  'gu'
);
const UPPERCASE_CLASS_JOVIE =
  /className=(['"`])[^'"`]*(?<![\w-])uppercase(?![\w-])[^'"`]*\1[^>]*>[^<{]*Jovie/gu;

/**
 * The product name is exactly "Jovie" in user-visible copy. Flags JOVIE,
 * standalone lowercase jovie in JSX text or multi-word strings, and Tailwind
 * `uppercase` on an element whose text contains Jovie. Code tokens (CLI
 * commands, @jovie/* packages, jov.ie, schema ids, env vars) are exempt by
 * construction of the patterns.
 */
export function findBrandCasing(source: string, file: string): CorrectionHit[] {
  const code = stripComments(source);
  const hits: CorrectionHit[] = [];
  const add = (rule: string, index: number, text: string) =>
    hits.push({ file, line: lineAt(code, index), rule, text: clip(text) });
  const scan = (text: string, offset: number) => {
    for (const match of text.matchAll(UPPER_JOVIE)) {
      add('brand-upper', offset + (match.index ?? 0), text);
    }
    for (const match of text.matchAll(LOWER_JOVIE)) {
      add('brand-lower', offset + (match.index ?? 0), text);
    }
  };
  for (const match of code.matchAll(JSX_TEXT_NODE)) {
    scan(match[1] ?? '', (match.index ?? 0) + 1);
  }
  for (const match of code.matchAll(STRING_LITERAL)) {
    const value = match[2] ?? '';
    if (/\s/u.test(value.trim()) || /JOVIE/u.test(value)) {
      scan(value, (match.index ?? 0) + 1);
    }
  }
  for (const match of code.matchAll(UPPERCASE_CLASS_JOVIE)) {
    add('brand-uppercase-transform', match.index ?? 0, match[0]);
  }
  const seen = new Set<string>();
  return hits.filter(hit => {
    const key = `${hit.line}:${hit.rule}:${hit.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function listBrandCopyFiles(repoRoot: string): string[] {
  const dataDir = resolve(repoRoot, 'apps/web/data');
  const copy = readdirSync(dataDir)
    .filter(name => /Copy\.ts$/u.test(name))
    .map(name => `apps/web/data/${name}`);
  return [...new Set([...listDesignRuleFiles(repoRoot), ...copy])].sort();
}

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
