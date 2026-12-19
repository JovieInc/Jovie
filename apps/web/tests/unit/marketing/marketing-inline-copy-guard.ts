// Test-only scanner for inline marketing copy in route files (JOV-17661).
// Marketing words, media, offers and CTA targets live in the data layer
// (apps/web/data/marketing/*, data/*Copy.ts); route files keep layout and
// behavior. Sync filesystem reads stay under tests/ (JOV-INV-031).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

export const INLINE_COPY_ROOTS = [
  'apps/web/app/(home)',
  'apps/web/app/(marketing)',
] as const;

const SOURCE_EXT = /\.tsx?$/u;
const SKIP_FILE = /\.(?:test|spec|stories)\.|\.d\.ts$/u;
const SKIP_DIR = new Set([
  'node_modules',
  '.next',
  'generated',
  '__snapshots__',
]);

/** JSX attributes whose string value is reader-facing copy. */
export const COPY_ATTRIBUTES = new Set([
  'alt',
  'aria-label',
  'body',
  'caption',
  'ctaLabel',
  'description',
  'eyebrow',
  'heading',
  'headline',
  'kicker',
  'label',
  'placeholder',
  'subheading',
  'subtitle',
  'tagline',
  'title',
]);

/** Object keys whose string value is reader-facing copy (metadata, props). */
export const COPY_KEYS = new Set([
  ...COPY_ATTRIBUTES,
  'answer',
  'cta',
  'name',
  'question',
  'summary',
  'text',
]);

/** Functions whose string arguments are reader-facing copy. */
export const COPY_CALLEES = new Set(['documentTitle']);

export type InlineCopyKind =
  | 'jsx-text'
  | 'copy-attribute'
  | 'copy-property'
  | 'copy-argument';

export interface InlineCopyHit {
  readonly file: string;
  readonly line: number;
  readonly kind: InlineCopyKind;
  readonly text: string;
}

/**
 * Reader-facing text: has a word, and is not a path, URL, token, or
 * lower-case identifier such as `website` or `summary_large_image`.
 */
export function isCopyText(raw: string): boolean {
  const value = raw
    .replace(/&(?:#\d+|#x[\da-f]+|[a-z]+);/giu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!/[A-Za-z]{2}/u.test(value)) return false;
  if (/^(?:\/|#|@|https?:|mailto:|tel:|\.)/u.test(value)) return false;
  if (!value.includes(' ') && /^[a-z0-9][\w.:/-]*$/u.test(value)) return false;
  return true;
}

function propertyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return null;
}

function stringValue(node: ts.Node | undefined): string | null {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    return [
      node.head.text,
      ...node.templateSpans.map(span => span.literal.text),
    ]
      .join(' ')
      .trim();
  }
  return null;
}

export function collectInlineCopyHits(
  source: string,
  file: string
): InlineCopyHit[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const hits: InlineCopyHit[] = [];
  const push = (node: ts.Node, kind: InlineCopyKind, text: string) => {
    if (!isCopyText(text)) return;
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    hits.push({
      file,
      line: line + 1,
      kind,
      text: text.replace(/\s+/gu, ' ').trim(),
    });
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      push(node, 'jsx-text', node.text);
    } else if (
      ts.isJsxExpression(node) &&
      node.parent &&
      (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
    ) {
      const value = stringValue(node.expression);
      if (value !== null) push(node, 'jsx-text', value);
    } else if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name)) {
      if (COPY_ATTRIBUTES.has(node.name.text)) {
        const init = node.initializer;
        const value =
          init && ts.isJsxExpression(init)
            ? stringValue(init.expression)
            : stringValue(init);
        if (value !== null) push(node, 'copy-attribute', value);
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      COPY_CALLEES.has(node.expression.text)
    ) {
      for (const arg of node.arguments) {
        const value = stringValue(arg);
        if (value !== null) push(arg, 'copy-argument', value);
      }
    } else if (ts.isPropertyAssignment(node)) {
      const key = propertyName(node.name);
      if (key && COPY_KEYS.has(key)) {
        const value = stringValue(node.initializer);
        if (value !== null) push(node, 'copy-property', value);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

export function listInlineCopyFiles(repoRoot: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (!SKIP_DIR.has(name)) walk(full);
      } else if (SOURCE_EXT.test(name) && !SKIP_FILE.test(name)) {
        out.push(relative(repoRoot, full).split('\\').join('/'));
      }
    }
  };
  for (const root of INLINE_COPY_ROOTS) walk(join(repoRoot, root));
  return out.sort();
}

/** Per-file inline copy counts; files with none are omitted. */
export function measureInlineCopy(repoRoot: string): {
  counts: Record<string, number>;
  hits: InlineCopyHit[];
} {
  const counts: Record<string, number> = {};
  const hits: InlineCopyHit[] = [];
  for (const file of listInlineCopyFiles(repoRoot)) {
    const fileHits = collectInlineCopyHits(
      readFileSync(join(repoRoot, file), 'utf8'),
      file
    );
    if (fileHits.length > 0) counts[file] = fileHits.length;
    hits.push(...fileHits);
  }
  return { counts, hits };
}

export interface InlineCopyRatchetResult {
  readonly grown: string[];
  readonly stale: string[];
}

/**
 * Growth anywhere (or any copy in a file the baseline does not list) fails.
 * A file below its baseline is stale: lower the baseline in the same change
 * so moved copy cannot drift back in.
 */
export function evaluateInlineCopyRatchet(
  measured: Record<string, number>,
  baseline: Record<string, number>
): InlineCopyRatchetResult {
  const grown: string[] = [];
  const stale: string[] = [];
  for (const [file, count] of Object.entries(measured)) {
    const allowed = baseline[file] ?? 0;
    if (count > allowed) grown.push(`${file}: ${count} > ${allowed}`);
  }
  for (const [file, allowed] of Object.entries(baseline)) {
    const count = measured[file] ?? 0;
    if (count < allowed) stale.push(`${file}: ${count} < ${allowed}`);
  }
  return { grown, stale };
}
