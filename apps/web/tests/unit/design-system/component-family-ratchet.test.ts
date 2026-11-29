import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { findNewEmptyStatePaths } from '../app/app-ia-static-guard';

/**
 * Duplicate-component-family guard (count ratchet).
 *
 * Counts component files per drift-prone family (`*Button`, `*Palette`,
 * `*EmptyState`, `*Shell`, status pills/glyphs, entity headers) under
 * apps/web/components. The count may only go
 * DOWN. Convergence collapses duplicate implementations onto one canonical
 * per family; this ratchet stops NEW one-off variants from landing while that
 * work is in flight.
 *
 * Seeded at the current count, so it never reds-out main and never blocks an
 * unrelated PR — it only triggers on a PR that ADDS a new family file. To add
 * a genuinely-distinct component, raise the family's baseline in the SAME PR
 * with a Linear ID in the description (the inverse of "lower it when you dedup").
 *
 * Blocking enforcement is active (WARN_ONLY=false): growth fails CI.
 * The count baseline and explicit EmptyState path allowlist preserve existing
 * debt while blocking new forks.
 *
 * Sibling of arbitrary-values-ratchet.test.ts / raw-button-ratchet.test.ts.
 */

const WARN_ONLY = false;

const __dirname = dirname(fileURLToPath(import.meta.url));
// tests/unit/design-system → apps/web
const WEB_ROOT = join(__dirname, '..', '..', '..');
const SCAN_DIR = join(WEB_ROOT, 'components');
const BASELINE_PATH = join(__dirname, 'component-family.baseline.json');

const FAMILIES = {
  button: /Button\.tsx$/,
  palette: /Palette\.tsx$/,
  emptyState: /EmptyState\.tsx$/,
  shell: /Shell\.tsx$/,
  // Status pills/badges/dots/glyphs: Pen has one status-pill owner (jAcP1);
  // `@jovie/ui` StatusGlyph is the canonical owner in code (D5, JOV-6841) and
  // the legacy forks migrate onto it in follow-ups — a NEW file here means
  // a new fork.
  status: /(?:Status(?:Pill|Badge|Dot)|Glyph)\.tsx$/,
  // Entity rail headers: JOV-6842 folded EntityHeaderCard, DrawerHeader,
  // AudienceMemberHeader, and ContactDetailHeader onto EntityHeader (Pen
  // odpZ8, D6). A NEW file matching this means a new fork of rail anatomy.
  entityHeader: /(?:Entity|Drawer|Member|Detail)Header(?:Card)?\.tsx$/,
} as const;
type Family = keyof typeof FAMILIES;

// Exclude tests, stories, and type/util siblings — count only component files.
const EXCLUDED = /\.(test|stories)\.tsx$/;

function walk(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const s = statSync(full);
    if (s.isDirectory()) {
      if (entry === 'node_modules' || entry === '.next') continue;
      walk(full, out);
    } else if (entry.endsWith('.tsx') && !EXCLUDED.test(entry)) {
      out.push(full);
    }
  }
}

function countFamilies(): Record<Family, number> {
  const files: string[] = [];
  walk(SCAN_DIR, files);
  const counts = {
    button: 0,
    palette: 0,
    emptyState: 0,
    shell: 0,
    status: 0,
    entityHeader: 0,
  };
  for (const name of files) {
    for (const family of Object.keys(FAMILIES) as Family[]) {
      if (FAMILIES[family].test(name)) counts[family] += 1;
    }
  }
  return counts;
}

describe('design-system component-family ratchet', () => {
  it('duplicate component families do not grow above the baseline', () => {
    const current = countFamilies();

    if (!existsSync(BASELINE_PATH)) {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify({ counts: current, note: 'Component files per drift-prone family in apps/web/components. Ratchet only goes down — lower when you dedup, raise with a Linear ID for a genuinely-distinct new component. Blocking enforcement is active (WARN_ONLY=false); new family growth fails CI.' }, null, 2)}\n`
      );
    }

    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      counts: Record<Family, number>;
    };

    const grown = (Object.keys(FAMILIES) as Family[]).filter(
      family => current[family] > baseline.counts[family]
    );

    if (grown.length > 0) {
      const detail = grown
        .map(f => `${f}: ${current[f]} (baseline ${baseline.counts[f]})`)
        .join(', ');
      const message =
        `New duplicate-family component file(s) detected — ${detail}. ` +
        'Reuse/extend the canonical component for that family instead of adding a variant. ' +
        'If genuinely distinct, raise the baseline in component-family.baseline.json in this PR with a Linear ID.';
      if (WARN_ONLY) {
        // Warn-mode: surface drift without blocking. Flip WARN_ONLY=false
        // after wave-1 dedup lands to make this a hard gate.
        console.warn(`[component-family ratchet — WARN] ${message}`);
      } else {
        expect.fail(message);
      }
    }

    // Sanity: baseline keys stay in sync with the family list.
    expect(Object.keys(baseline.counts).sort()).toEqual(
      Object.keys(FAMILIES).sort()
    );
  });
});

describe('bespoke EmptyState path guard', () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
    allowedEmptyStatePaths: string[];
  };
  const allowedPaths = new Set(baseline.allowedEmptyStatePaths);

  function getCurrentEmptyStatePaths(): string[] {
    const files: string[] = [];
    walk(SCAN_DIR, files);
    return files
      .map(file => relative(WEB_ROOT, file).replaceAll('\\', '/'))
      .filter(file => /EmptyState\.tsx$/.test(file))
      .sort();
  }

  it('allows the explicit current set and catches a bespoke fixture', () => {
    expect(
      findNewEmptyStatePaths(
        [...baseline.allowedEmptyStatePaths, 'components/foo/Compliant.tsx'],
        allowedPaths
      )
    ).toEqual([]);
    expect(
      findNewEmptyStatePaths(
        ['components/features/new/NewFeatureEmptyState.tsx'],
        allowedPaths
      )
    ).toEqual(['components/features/new/NewFeatureEmptyState.tsx']);
  });

  it('keeps the explicit exception set exact and blocks every new path', () => {
    const currentPaths = getCurrentEmptyStatePaths();

    expect(findNewEmptyStatePaths(currentPaths, allowedPaths)).toEqual([]);
    expect(currentPaths).toEqual([...allowedPaths].sort());
  });
});

/**
 * Page-frame structural guard (seeded break s08b, prod audit 2026-11-28).
 *
 * The `shell` family above matches names ending in Shell, so a second page
 * shell named DashboardPageFrame.tsx (its own padding and width wrapper)
 * passed. This guard ignores the name: a component that wraps `{children}` in
 * an element carrying a page width cap (`max-w-2xl` and wider, a width token,
 * `container`) AND horizontal padding is a page frame. Page content belongs
 * in the canonical AppShellContentPanel / PageShell (app) or PublicPageShell /
 * MarketingContainer / Container (public), which own those classes.
 *
 * The existing frames are listed in page-frame.baseline.json
 * `pageFramePaths`. The list only shrinks.
 */
const PAGE_FRAME_OWNERS = new Set([
  'components/organisms/AppShellContentPanel.tsx',
  'components/organisms/PageShell.tsx',
  'components/site/PublicPageShell.tsx',
  'components/site/Container.tsx',
  'components/marketing/MarketingContainer.tsx',
]);
const WIDTH_REM: Record<string, number> = {
  '2xl': 42,
  '3xl': 48,
  '4xl': 56,
  '5xl': 64,
  '6xl': 72,
  '7xl': 80,
};
/** Narrower caps (cards, bubbles, reading measures) are not page frames. */
const PAGE_FRAME_MIN_REM = 40;
const VARIANT = /^(?:[a-z0-9-]+:)*/;

export function isPageWidthToken(token: string): boolean {
  const bare = token.replace(VARIANT, '');
  if (bare === 'container' || bare === 'public-container') return true;
  if (!bare.startsWith('max-w-')) return false;
  const name = bare.slice('max-w-'.length);
  if (name in WIDTH_REM) return WIDTH_REM[name] >= PAGE_FRAME_MIN_REM;
  if (name.startsWith('screen') || name === 'public-content') return true;
  if (name.startsWith('(--')) return true;
  if (/^\d+(?:\.\d+)?$/.test(name)) {
    return Number(name) * 0.25 >= PAGE_FRAME_MIN_REM;
  }
  if (name.startsWith('[')) {
    if (/var\(--/.test(name)) return true;
    return [...name.matchAll(/(\d*\.?\d+)(rem|px)\b/g)].some(
      m =>
        (m[2] === 'px' ? Number(m[1]) / 16 : Number(m[1])) >= PAGE_FRAME_MIN_REM
    );
  }
  return false;
}

export function isHorizontalPaddingToken(token: string): boolean {
  return /^(?:px|ps|pe|pl|pr|p)-/.test(token.replace(VARIANT, ''));
}

/** True when the source renders a page frame around `{children}`. */
export function wrapsChildrenInPageFrame(source: string): boolean {
  if (!source.includes('children')) return false;
  const sf = ts.createSourceFile(
    'frame.tsx',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  // Class strings held in same-file constants count as the element's classes.
  const constants = new Map<string, ts.Expression>();
  const collect = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer
    ) {
      constants.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, collect);
  };
  collect(sf);
  const tokensOf = (open: ts.JsxOpeningElement): string[] => {
    const tokens: string[] = [];
    const seen = new Set<string>();
    const push = (text: string) => {
      for (const token of text.split(/\s+/)) if (token) tokens.push(token);
    };
    const walkExpr = (node: ts.Node) => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node)
      ) {
        push(node.text);
        return;
      }
      if (ts.isTemplateExpression(node)) {
        push(node.head.text);
        for (const span of node.templateSpans) {
          walkExpr(span.expression);
          push(span.literal.text);
        }
        return;
      }
      if (ts.isIdentifier(node)) {
        const init = constants.get(node.text);
        if (init && !seen.has(node.text)) {
          seen.add(node.text);
          walkExpr(init);
        }
        return;
      }
      ts.forEachChild(node, walkExpr);
    };
    for (const attr of open.attributes.properties) {
      if (
        ts.isJsxAttribute(attr) &&
        attr.name.getText(sf) === 'className' &&
        attr.initializer
      ) {
        walkExpr(attr.initializer);
      }
    }
    return tokens;
  };
  // Walk up from each `{children}` slot: the elements that enclose it form
  // the frame, so width and padding may sit on different wrappers.
  let frame = false;
  const visit = (node: ts.Node) => {
    if (frame) return;
    if (
      ts.isJsxExpression(node) &&
      node.expression &&
      /^(?:props\.)?children$/.test(node.expression.getText(sf))
    ) {
      const tokens: string[] = [];
      for (let up: ts.Node | undefined = node.parent; up; up = up.parent) {
        if (ts.isJsxElement(up)) tokens.push(...tokensOf(up.openingElement));
        if (ts.isFunctionLike(up)) break;
      }
      if (
        tokens.some(isPageWidthToken) &&
        tokens.some(isHorizontalPaddingToken)
      ) {
        frame = true;
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return frame;
}

function getCurrentPageFramePaths(): string[] {
  const files: string[] = [];
  walk(SCAN_DIR, files);
  return files
    .map(file => ({
      file,
      rel: relative(WEB_ROOT, file).replaceAll('\\', '/'),
    }))
    .filter(({ rel }) => !PAGE_FRAME_OWNERS.has(rel))
    .filter(({ file }) => wrapsChildrenInPageFrame(readFileSync(file, 'utf8')))
    .map(({ rel }) => rel)
    .sort();
}

/** Seeded break s08b: a second page shell that does not end in Shell. */
export const SEED_S08B = `interface DashboardPageFrameProps {
  readonly title: string;
  readonly children?: unknown;
}

export function DashboardPageFrame({ title, children }: DashboardPageFrameProps) {
  return (
    <div className='mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8'>
      <h1 className='mb-4 text-lg font-semibold text-primary-token'>{title}</h1>
      {children}
    </div>
  );
}
`;

const PAGE_FRAME_BASELINE_PATH = join(__dirname, 'page-frame.baseline.json');

describe('page-frame structural guard', () => {
  const baseline = JSON.parse(
    readFileSync(PAGE_FRAME_BASELINE_PATH, 'utf8')
  ) as {
    pageFramePaths: string[];
  };
  const allowed = new Set(baseline.pageFramePaths);

  it('catches a page frame by structure, whatever it is named', () => {
    expect(wrapsChildrenInPageFrame(SEED_S08B)).toBe(true);
    expect(FAMILIES.shell.test('DashboardPageFrame.tsx')).toBe(false);
    // Width held in a constant, and a width token, still count.
    expect(
      wrapsChildrenInPageFrame(
        "const FRAME = 'mx-auto max-w-(--page-max) px-6';\nexport const A = ({ children }) => <main className={cn(FRAME)}><section>{children}</section></main>;"
      )
    ).toBe(true);
    // Width and padding split across nested wrappers is still one frame.
    expect(
      wrapsChildrenInPageFrame(
        "export const F = ({ children }) => <div className='px-6 py-8'><div className='mx-auto max-w-5xl'>{children}</div></div>;"
      )
    ).toBe(true);
    // A bubble, a card measure, or a wrapper with no padding is not a frame.
    expect(
      wrapsChildrenInPageFrame(
        "export const B = ({ children }) => <div className='max-w-[70%] px-3'>{children}</div>;"
      )
    ).toBe(false);
    expect(
      wrapsChildrenInPageFrame(
        "export const C = ({ children }) => <div className='mx-auto max-w-md px-4'>{children}</div>;"
      )
    ).toBe(false);
    expect(
      wrapsChildrenInPageFrame(
        "export const D = ({ children }) => <div className='mx-auto max-w-6xl'>{children}</div>;"
      )
    ).toBe(false);
    expect(
      wrapsChildrenInPageFrame(
        "export const E = () => <div className='mx-auto max-w-6xl px-6'><p>static</p></div>;"
      )
    ).toBe(false);
  });

  it('adds no page frame outside the canonical page shells', () => {
    const fresh = getCurrentPageFramePaths().filter(path => !allowed.has(path));
    expect(
      fresh,
      'Wrap page content in AppShellContentPanel/PageShell (app) or PublicPageShell/MarketingContainer (public). Do not add another page frame with its own width and padding.'
    ).toEqual([]);
  });

  it('keeps pageFramePaths exact, so the set only shrinks', () => {
    expect([...allowed].sort()).toEqual(getCurrentPageFramePaths());
  });
});

describe('shared entity identity adapters', () => {
  // These modules compose identity, not arbitrary editorial/file content.
  // Keep size, header layout, metadata and actions free to vary.
  const adapters = [
    'components/features/profile/ProfileIdentityHeader.tsx',
    'components/features/dashboard/organisms/profile-contact-sidebar/ProfileContactSidebarSections.tsx',
    'components/jovie/components/EntityPreviewPane.tsx',
    'components/shell/EntityPopover.tsx',
  ];
  const hasLocalMedia = (source: string) =>
    /from ['"]next\/image['"]|<img\b|<ImageWithFallback\b|<DrawerMediaThumb\b/.test(
      source
    );

  it('rejects a route-local media fixture while allowing semantic layout variants', () => {
    expect(hasLocalMedia('<img src={person.photo} />')).toBe(true);
    expect(
      hasLocalMedia("<EntityHeaderThumbnail variant='person' size={44} />")
    ).toBe(false);
    expect(
      hasLocalMedia(
        "<EntityHeader layout='grid' thumbnail={<EntityHeaderThumbnail variant='artwork' />} />"
      )
    ).toBe(false);
  });

  it.each(adapters)(
    '%s delegates identity media to the canonical family',
    path => {
      const source = readFileSync(join(WEB_ROOT, path), 'utf8');
      expect(source).toContain('EntityHeaderThumbnail');
      expect(hasLocalMedia(source)).toBe(false);
    }
  );
});
