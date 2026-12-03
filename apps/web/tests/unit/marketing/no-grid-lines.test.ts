import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Marketing surfaces draw no grid lines (Tim, 2026-11-29: "no grid lines ever.
 * no literal shit"). No blueprint grids, frame guides or tiled hairlines as
 * decoration. Content edges and list separators are borders, not grids, and
 * stay allowed. This fails the build when a grid comes back.
 */
const ROOT = join(__dirname, '../../..');
const MARKETING_CSS_ROOTS = [
  'components/homepage',
  'components/marketing',
  'components/site',
  'app/(home)',
  'app/(marketing)',
];

const GRID_PATTERNS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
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

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function marketingCss(): string[] {
  return MARKETING_CSS_ROOTS.flatMap(root => {
    const dir = join(ROOT, root);
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter(file => file.endsWith('.css'))
      .map(file => join(dir, file));
  }).sort();
}

function findGridLines(css: string): string[] {
  const body = stripComments(css);
  return GRID_PATTERNS.filter(({ pattern }) => pattern.test(body)).map(
    ({ name }) => name
  );
}

describe('marketing surfaces draw no grid lines', () => {
  it('scans the marketing stylesheets', () => {
    expect(marketingCss().length).toBeGreaterThan(10);
  });

  it('finds no grid, guide or tiled hairline in any of them', () => {
    const hits = marketingCss().flatMap(file =>
      findGridLines(readFileSync(file, 'utf8')).map(
        name => `${relative(ROOT, file)}: ${name}`
      )
    );
    expect(hits).toEqual([]);
  });

  it('catches the grids it is meant to catch (fixtures)', () => {
    expect(
      findGridLines(
        '.a{background-image:linear-gradient(90deg,#fff 1px,transparent 1px);}'
      )
    ).toContain('hairline tile (a 1px line then transparent)');
    expect(
      findGridLines(
        '.a{background:repeating-linear-gradient(0deg,#000 0 1px,#0000 1px 8px);}'
      )
    ).toContain('repeating gradient');
    expect(
      findGridLines(
        '.a{background-image:linear-gradient(90deg,transparent calc(var(--s) - 1px),#fff 0);}'
      )
    ).toContain('hard 1px stop (a guide line drawn on a box)');
    expect(findGridLines(':root{--hv3-guide: #fff;}')).toContain(
      'grid or guide variable'
    );
    // A border or a fading horizon line is not a grid.
    expect(
      findGridLines(
        '.a{border-top:1px solid #222;background:linear-gradient(90deg,transparent,#fff 50%,transparent);}'
      )
    ).toEqual([]);
    // Comments explaining the rule never trip it.
    expect(
      findGridLines('/* repeating-linear-gradient was removed */')
    ).toEqual([]);
  });
});

describe('homepage separators fade to black', () => {
  const read = (file: string) =>
    stripComments(
      readFileSync(join(ROOT, 'components/homepage/v3', file), 'utf8')
    );

  it('draws no solid hairline across a chapter list', () => {
    expect(read('chapters.css')).not.toMatch(
      /border-(?:top|bottom)\s*:\s*1px\s+solid/
    );
  });

  it('lets the sparse releases capture fall off into black past its rows', () => {
    const cinema = read('cinema.css');
    for (const frame of [
      '.hv3-rig--hero .hv3-window',
      '.hv3-releases .hv3-plate',
    ])
      expect(cinema).toMatch(
        new RegExp(
          `${frame.replace(/[.-]/g, '\\$&')}\\s*\\{[^}]*mask-image:\\s*linear-gradient\\(180deg,\\s*black\\s+\\d+%,\\s*transparent\\s+\\d+%\\)`
        )
      );
  });

  it('defines the separator as a line that is transparent at both ends', () => {
    expect(read('stage.css')).toMatch(
      /--hv3-fade-rule\s*:\s*linear-gradient\(\s*90deg,\s*transparent,[^;]*transparent\s*\);/
    );
  });
});
