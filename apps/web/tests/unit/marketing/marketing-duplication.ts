import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import ts from 'typescript';

/**
 * Structural clone detector for marketing surfaces (JOV-17662, parent
 * JOV-17658). A section copied into a second file, with its identifiers
 * renamed or its strings rewritten, is still the same section: the page should
 * pick the shared section and pass its copy as data. Each file is reduced to a
 * normalized syntax stream (node kinds, with JSX tag and attribute names kept
 * and every other identifier, string, number and JSX text erased), and any
 * run of at least DUPLICATION_MIN_TOKENS tokens that also appears in another file
 * counts as duplicated. Imports and type declarations are skipped.
 */

export const DUPLICATION_ROOTS = [
  'apps/web/app/(home)',
  'apps/web/app/(marketing)',
  'apps/web/components/homepage',
  'apps/web/components/marketing',
] as const;

export const DUPLICATION_MIN_TOKENS = 60;

export const DUPLICATION_BASELINE_SCHEMA =
  'jovie.marketing-duplication-baseline/v1';

export interface DuplicationSource {
  readonly file: string;
  readonly source: string;
}

export interface CloneRange {
  readonly file: string;
  readonly startLine: number;
  readonly endLine: number;
}

export interface CloneGroup {
  readonly tokens: number;
  readonly ranges: readonly CloneRange[];
}

export interface FileDuplication {
  readonly duplicatedTokens: number;
  readonly partners: readonly string[];
}

export interface DuplicationReport {
  readonly files: Readonly<Record<string, FileDuplication>>;
  readonly groups: readonly CloneGroup[];
}

export interface DuplicationBaseline {
  readonly schema: typeof DUPLICATION_BASELINE_SCHEMA;
  readonly issue: string;
  readonly minTokens: number;
  readonly roots: readonly string[];
  readonly tighten: 'auto';
  readonly totalDuplicatedTokens: number;
  readonly files: Readonly<Record<string, FileDuplication>>;
  readonly groups: readonly CloneGroup[];
}

interface Token {
  readonly value: string;
  readonly line: number;
}

const SKIPPED_KINDS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.ExportDeclaration,
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.TypeReference,
  ts.SyntaxKind.TypeLiteral,
  ts.SyntaxKind.UnionType,
  ts.SyntaxKind.IntersectionType,
  ts.SyntaxKind.ArrayType,
  ts.SyntaxKind.JSDoc,
]);

function isJsxName(node: ts.Node): boolean {
  const parent = node.parent;
  if (!parent) return false;
  if (
    (ts.isJsxOpeningElement(parent) ||
      ts.isJsxSelfClosingElement(parent) ||
      ts.isJsxClosingElement(parent)) &&
    parent.tagName === node
  )
    return true;
  if (ts.isJsxAttribute(parent) && parent.name === node) return true;
  if (ts.isPropertyAccessExpression(parent) && isJsxName(parent)) return true;
  return false;
}

function leafValue(node: ts.Node): string | null {
  if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) {
    return isJsxName(node) ? `jsx:${node.text}` : 'id';
  }
  if (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    node.kind === ts.SyntaxKind.TemplateHead ||
    node.kind === ts.SyntaxKind.TemplateMiddle ||
    node.kind === ts.SyntaxKind.TemplateTail
  )
    return 'str';
  if (ts.isNumericLiteral(node) || ts.isBigIntLiteral(node)) return 'num';
  if (ts.isJsxText(node))
    return node.containsOnlyTriviaWhiteSpaces ? null : 'text';
  return null;
}

/** Normalized syntax stream for one TSX/TS source. */
export function tokenize(file: string, source: string): Token[] {
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const tokens: Token[] = [];
  const visit = (node: ts.Node): void => {
    if (SKIPPED_KINDS.has(node.kind)) return;
    const line =
      sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line +
      1;
    const leaf = leafValue(node);
    if (leaf !== null) {
      tokens.push({ value: leaf, line });
      return;
    }
    if (ts.isJsxText(node)) return;
    tokens.push({ value: ts.SyntaxKind[node.kind] ?? String(node.kind), line });
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sourceFile, visit);
  return tokens;
}

function windowKeys(tokens: readonly Token[], window: number): string[] {
  const keys: string[] = [];
  for (let start = 0; start + window <= tokens.length; start += 1) {
    const hash = createHash('sha1');
    for (let index = start; index < start + window; index += 1) {
      hash.update(tokens[index]?.value ?? '');
      hash.update('\u0000');
    }
    keys.push(hash.digest('base64'));
  }
  return keys;
}

interface Occurrence {
  readonly file: string;
  readonly start: number;
}

/**
 * Every window that occurs in two or more files marks its tokens duplicated in
 * each of those files. Runs of consecutive shared windows between the same
 * file set merge into one clone group.
 */
export function findDuplication(
  sources: readonly DuplicationSource[],
  window: number = DUPLICATION_MIN_TOKENS
): DuplicationReport {
  const tokensByFile = new Map<string, Token[]>();
  const occurrences = new Map<string, Occurrence[]>();
  for (const { file, source } of sources) {
    const tokens = tokenize(file, source);
    tokensByFile.set(file, tokens);
    windowKeys(tokens, window).forEach((key, start) => {
      const list = occurrences.get(key) ?? [];
      list.push({ file, start });
      occurrences.set(key, list);
    });
  }

  const covered = new Map<string, Set<number>>();
  const partners = new Map<string, Set<string>>();
  const sharedStarts = new Map<string, Map<number, string>>();
  for (const list of occurrences.values()) {
    const files = [...new Set(list.map(item => item.file))].sort();
    if (files.length < 2) continue;
    const signature = files.join('\n');
    for (const { file, start } of list) {
      const set = covered.get(file) ?? new Set<number>();
      for (let index = start; index < start + window; index += 1)
        set.add(index);
      covered.set(file, set);
      const peers = partners.get(file) ?? new Set<string>();
      for (const other of files) if (other !== file) peers.add(other);
      partners.set(file, peers);
      const starts = sharedStarts.get(file) ?? new Map<number, string>();
      if (!starts.has(start)) starts.set(start, signature);
      sharedStarts.set(file, starts);
    }
  }

  const files: Record<string, FileDuplication> = {};
  for (const [file, set] of [...covered.entries()].sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    files[file] = {
      duplicatedTokens: set.size,
      partners: [...(partners.get(file) ?? [])].sort(),
    };
  }

  const groupsBySignature = new Map<string, Map<string, CloneRange[]>>();
  const groupTokens = new Map<string, number>();
  for (const [file, starts] of sharedStarts) {
    const tokens = tokensByFile.get(file) ?? [];
    const ordered = [...starts.entries()].sort(([a], [b]) => a - b);
    let runStart = -1;
    let runEnd = -1;
    let runSignature = '';
    const flush = () => {
      if (runStart < 0) return;
      const last = Math.min(runEnd + window - 1, tokens.length - 1);
      const ranges = groupsBySignature.get(runSignature) ?? new Map();
      const list = ranges.get(file) ?? [];
      list.push({
        file,
        startLine: tokens[runStart]?.line ?? 0,
        endLine: tokens[last]?.line ?? 0,
      });
      ranges.set(file, list);
      groupsBySignature.set(runSignature, ranges);
      if (file === runSignature.split('\n')[0]) {
        groupTokens.set(
          runSignature,
          (groupTokens.get(runSignature) ?? 0) + (last - runStart + 1)
        );
      }
    };
    for (const [start, signature] of ordered) {
      if (signature === runSignature && start <= runEnd + window) {
        runEnd = start;
        continue;
      }
      flush();
      runStart = start;
      runEnd = start;
      runSignature = signature;
    }
    flush();
  }

  const groups: CloneGroup[] = [...groupsBySignature.entries()]
    .map(([signature, ranges]) => ({
      tokens: groupTokens.get(signature) ?? 0,
      ranges: [...ranges.values()]
        .flat()
        .sort(
          (a, b) => a.file.localeCompare(b.file) || a.startLine - b.startLine
        ),
    }))
    .sort(
      (a, b) =>
        b.tokens - a.tokens ||
        (a.ranges[0]?.file ?? '').localeCompare(b.ranges[0]?.file ?? '')
    );

  return { files, groups };
}

function isScannable(file: string): boolean {
  if (!file.endsWith('.tsx')) return false;
  return (
    !/\.(test|spec|stories|states\.stories|certificate\.test)\.tsx$/.test(
      file
    ) &&
    !file.includes('/__tests__/') &&
    !file.includes('/storybook/')
  );
}

function walk(directory: string, out: string[]): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const absolute = join(directory, entry.name);
    if (entry.isDirectory()) walk(absolute, out);
    else if (entry.isFile() && isScannable(absolute)) out.push(absolute);
  }
}

export function listDuplicationFiles(
  repoRoot: string,
  roots: readonly string[] = DUPLICATION_ROOTS
): string[] {
  const files: string[] = [];
  for (const root of roots) {
    const absolute = resolve(repoRoot, root);
    if (!statSync(absolute, { throwIfNoEntry: false })?.isDirectory()) continue;
    walk(absolute, files);
  }
  return files
    .map(file => relative(repoRoot, file).split('\\').join('/'))
    .sort();
}

export function scanMarketingDuplication(
  repoRoot: string,
  roots: readonly string[] = DUPLICATION_ROOTS
): DuplicationReport {
  return findDuplication(
    listDuplicationFiles(repoRoot, roots).map(file => ({
      file,
      source: readFileSync(join(repoRoot, file), 'utf8'),
    }))
  );
}

export interface RatchetResult {
  readonly violations: readonly string[];
  readonly tightened: DuplicationBaseline | null;
}

/**
 * Shrink-only ratchet: a file may not gain duplicated tokens, and a file
 * outside the baseline may not have any. When every file is at or below its
 * row and at least one shrank, the tightened baseline is returned.
 */
export function compareToBaseline(
  report: DuplicationReport,
  baseline: DuplicationBaseline
): RatchetResult {
  const violations: string[] = [];
  let shrank = Object.keys(baseline.files).some(file => !report.files[file]);
  for (const [file, row] of Object.entries(report.files)) {
    const known = baseline.files[file];
    if (!known) {
      violations.push(
        `${file}: ${row.duplicatedTokens} duplicated tokens shared with ${row.partners.join(', ')} (new duplication; reuse the shared section and pass copy as data)`
      );
      continue;
    }
    if (row.duplicatedTokens > known.duplicatedTokens) {
      violations.push(
        `${file}: duplicated tokens grew ${known.duplicatedTokens} -> ${row.duplicatedTokens} (shared with ${row.partners.join(', ')})`
      );
    } else if (row.duplicatedTokens < known.duplicatedTokens) {
      shrank = true;
    }
  }
  if (violations.length > 0 || !shrank) return { violations, tightened: null };
  return { violations, tightened: buildBaseline(report, baseline.issue) };
}

export function buildBaseline(
  report: DuplicationReport,
  issue: string
): DuplicationBaseline {
  return {
    schema: DUPLICATION_BASELINE_SCHEMA,
    issue,
    minTokens: DUPLICATION_MIN_TOKENS,
    roots: [...DUPLICATION_ROOTS],
    tighten: 'auto',
    totalDuplicatedTokens: Object.values(report.files).reduce(
      (sum, row) => sum + row.duplicatedTokens,
      0
    ),
    files: report.files,
    groups: report.groups,
  };
}
