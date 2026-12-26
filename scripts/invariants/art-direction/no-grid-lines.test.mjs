import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * Marketing surfaces draw no grid lines (Tim, 2026-11-29: "no grid lines ever.
 * no literal shit"). No blueprint grids, frame guides or tiled hairlines as
 * decoration. Content edges and list separators are borders, not grids, and
 * stay allowed. This fails the build when a grid comes back.
 */
const ROOT = fileURLToPath(new URL('../../../apps/web', import.meta.url));
const MARKETING_CSS_ROOTS = [
  'components/homepage',
  'components/marketing',
  'components/site',
  'app/(home)',
  'app/(marketing)',
];

export const GRID_PATTERNS = [
  {
    name: 'repeating gradient',
    pattern: /repeating-(?:linear|radial|conic)-gradient/,
  },
  {
    name: 'hairline tile (a 1px line then transparent)',
    pattern: /gradient\([^;{}]*?\b[01]px\s*,\s*transparent\s+[01]px/s,
  },
  {
    name: 'hard 1px stop (a guide line drawn on a box)',
    pattern: /gradient\([^;{}]*?calc\([^;{}]*?[+-]\s*1px\)/s,
  },
  {
    name: 'grid or guide variable',
    pattern: /--[\w-]*(?:guide|grid-line|gridline|blueprint)[\w-]*\s*:/,
  },
];

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function marketingCss() {
  return MARKETING_CSS_ROOTS.flatMap(root => {
    const dir = join(ROOT, root);
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter(file => file.endsWith('.css'))
      .map(file => join(dir, file));
  }).sort();
}

export function findGridLines(css) {
  const body = stripComments(css);
  return GRID_PATTERNS.filter(({ pattern }) => pattern.test(body)).map(
    ({ name }) => name
  );
}

describe('marketing surfaces draw no grid lines', () => {
  it('scans the marketing stylesheets', () => {
    assert.ok(marketingCss().length > 10);
  });

  it('finds no grid, guide or tiled hairline in any of them', () => {
    const hits = marketingCss().flatMap(file =>
      findGridLines(readFileSync(file, 'utf8')).map(
        name => `${relative(ROOT, file)}: ${name}`
      )
    );
    assert.deepEqual(hits, []);
  });

  it('catches the grids it is meant to catch (fixtures)', () => {
    assert.ok(
      findGridLines(
        '.a{background-image:linear-gradient(90deg,#fff 1px,transparent 1px);}'
      ).includes('hairline tile (a 1px line then transparent)')
    );
    assert.ok(
      findGridLines(
        '.a{background:repeating-linear-gradient(0deg,#000 0 1px,#0000 1px 8px);}'
      ).includes('repeating gradient')
    );
    assert.ok(
      findGridLines(
        '.a{background-image:linear-gradient(90deg,transparent calc(var(--s) - 1px),#fff 0);}'
      ).includes('hard 1px stop (a guide line drawn on a box)')
    );
    assert.ok(
      findGridLines(':root{--hv3-guide: #fff;}').includes(
        'grid or guide variable'
      )
    );
    // A border or a fading horizon line is not a grid.
    assert.deepEqual(
      findGridLines(
        '.a{border-top:1px solid #222;background:linear-gradient(90deg,transparent,#fff 50%,transparent);}'
      ),
      []
    );
    // Comments explaining the rule never trip it.
    assert.deepEqual(
      findGridLines('/* repeating-linear-gradient was removed */'),
      []
    );
  });
});

describe('homepage separators fade to black', () => {
  const read = file =>
    stripComments(
      readFileSync(join(ROOT, 'components/homepage/v3', file), 'utf8')
    );

  it('draws no solid hairline across a chapter list', () => {
    assert.doesNotMatch(
      read('chapters.css'),
      /border-(?:top|bottom)\s*:\s*1px\s+solid/
    );
  });

  it('lets the computer fall off inside the last visible row', () => {
    // JOV-17979: only the catalog window fades. The phone keeps a hairline
    // all the way round, so it is not masked.
    assert.match(
      read('chapters.css'),
      /\.hv3-shot__mac\s*\{\s*mask-image:\s*linear-gradient\(\s*180deg,\s*var\(--color-accent-blue\)\s+85%,\s*transparent\s+100%\s*\)/
    );
    assert.doesNotMatch(
      read('chapters.css'),
      /\.hv3-shot__phone\s*\{[^}]*mask-image/
    );
  });

  it('defines the separator as a line that is transparent at both ends', () => {
    assert.match(
      read('stage.css'),
      /--hv3-fade-rule\s*:\s*linear-gradient\(\s*90deg,\s*transparent,[^;]*transparent\s*\);/
    );
  });
});
