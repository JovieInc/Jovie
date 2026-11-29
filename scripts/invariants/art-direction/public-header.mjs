/**
 * Public pages take their header and chrome from PublicPageShell (HDR).
 *
 * The shared marketing header (MarketingHeader through HeaderNav) and footer
 * (MarketingFooter) are mounted by PublicPageShell in the public layouts. A
 * page or public component that hand-writes its own `<header>`, `role="banner"`,
 * or a site `<nav>` forks the chrome. Seeded break s01a (a bespoke header with
 * a logo and nav links in the integrations page) passed every check.
 *
 * Flagged, per file, outside the chrome owners:
 *  - bespoke-header: a `<header>` element or `role="banner"`.
 *  - bespoke-nav: a `<nav>` element or `role="navigation"`, unless its
 *    aria-label names an in-page aid (breadcrumb, pagination, table of
 *    contents, on this page).
 *
 * Existing hits are recorded in public-header.baseline.json and only shrink.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { REPO_ROOT, relPath, walkFiles } from './paths.mjs';
import { ancestorJson, evaluateRatchet } from './ratchet.mjs';

export const PUBLIC_HEADER_BASELINE =
  'scripts/invariants/art-direction/public-header.baseline.json';

export const PUBLIC_HEADER_ROOTS = Object.freeze([
  'apps/web/app/(marketing)',
  'apps/web/app/(home)',
  'apps/web/app/(dynamic)',
  'apps/web/components/marketing',
  'apps/web/components/homepage',
  'apps/web/components/site',
]);

/** The shared chrome. These own the public header, nav and footer. */
export const CHROME_OWNERS = Object.freeze(
  new Set([
    'apps/web/components/site/PublicPageShell.tsx',
    'apps/web/components/site/MarketingHeader.tsx',
    'apps/web/components/site/MarketingFooter.tsx',
    'apps/web/components/organisms/HeaderNav.tsx',
  ])
);

const IN_PAGE_NAV = /breadcrumb|pagination|table of contents|on this page/i;

export const GUIDANCE =
  'Public pages take their header and nav from PublicPageShell (MarketingHeader, MarketingFooter). Do not hand-write a <header> or a site <nav>; use a <div> for a section heading block.';

function attributeText(open, name) {
  for (const attr of open.attributes.properties) {
    if (!ts.isJsxAttribute(attr) || attr.name.getText() !== name) continue;
    const init = attr.initializer;
    if (!init) return '';
    if (ts.isStringLiteral(init)) return init.text;
    if (ts.isJsxExpression(init) && init.expression) {
      const expr = init.expression;
      if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr))
        return expr.text;
      return expr.getText();
    }
    return init.getText();
  }
  return null;
}

/** Kinds of bespoke chrome found in one source, in document order. */
export function bespokeChrome(source, file = 'fixture.tsx') {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );
  const found = [];
  const visit = node => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      const role = attributeText(node, 'role');
      if (tag === 'header' || role === 'banner') {
        found.push('bespoke-header');
      } else if (tag === 'nav' || role === 'navigation') {
        const label = attributeText(node, 'aria-label') ?? '';
        if (!IN_PAGE_NAV.test(label)) found.push('bespoke-nav');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** Ids for one file: `<kind>:<file>#<n>`, counted per kind. */
export function publicHeaderIds(source, file) {
  if (CHROME_OWNERS.has(file)) return [];
  if (!/<(?:header|nav)\b|role\s*=/.test(source)) return [];
  const seen = new Map();
  return bespokeChrome(source, file).map(kind => {
    const n = (seen.get(kind) ?? 0) + 1;
    seen.set(kind, n);
    return `${kind}:${file}#${n}`;
  });
}

export function scanPublicHeader(repoRoot = REPO_ROOT) {
  const ids = [];
  const files = walkFiles(repoRoot, PUBLIC_HEADER_ROOTS, {
    exts: new Set(['.tsx']),
  });
  for (const absolute of files) {
    const rel = relPath(repoRoot, absolute);
    ids.push(...publicHeaderIds(readFileSync(absolute, 'utf8'), rel));
  }
  return ids.sort();
}

export function checkPublicHeader(repoRoot = REPO_ROOT, recordedIds) {
  const current = scanPublicHeader(repoRoot);
  const recorded =
    recordedIds ??
    JSON.parse(readFileSync(join(repoRoot, PUBLIC_HEADER_BASELINE), 'utf8'))
      .ids;
  const ancestor = ancestorJson(repoRoot, PUBLIC_HEADER_BASELINE);
  if (!ancestor.ok) return { failures: [ancestor.error], ids: current };
  const errors = evaluateRatchet({
    current,
    recorded,
    ancestor: ancestor.ancestor ? ancestor.ancestor.ids : null,
  });
  return {
    failures: errors.length > 0 ? [GUIDANCE, ...errors] : [],
    ids: current,
  };
}

export const check = checkPublicHeader;
