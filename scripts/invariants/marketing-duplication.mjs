// @queue-drift-baseline {"baseline":"scripts/invariants/marketing-duplication.baseline.json","semantic":"combine-safe"}
/**
 * Marketing duplication ratchet (JOV-17659, part of JOV-17658). Run by
 * scripts/invariants/duplicate-literals.mjs, so it gates every PR wherever
 * that guard runs (pnpm ci:control:test, pnpm preflight:changed).
 *
 * Two scans over apps/web/app/(marketing), apps/web/app/(home),
 * apps/web/components/marketing and apps/web/components/homepage:
 *
 *  - marketing-sections: token-window clone detection (the jscpd / PMD CPD
 *    approach: hash every WINDOW-token run, flag runs that occur in more
 *    than one file). Tokens come from the TypeScript AST, so JSX text is
 *    tokenized correctly. String, template, number and JSX text values are
 *    normalized, so a section copied with reworded copy still matches (a
 *    Type-2 clone). Imports are skipped, and windows with few distinct
 *    tokens (repeated data rows) are ignored: content as data is the fix,
 *    not a finding. Count = duplicated source lines per file.
 *  - marketing-copy: the same sentence of copy (4+ words, case and
 *    punctuation folded) in more than one file. Count = such sentences per
 *    file.
 *
 * WINDOW = 50 matches the jscpd default (min-tokens 50).
 *
 * Existing offenders are a shrink-only ledger:
 * scripts/invariants/marketing-duplication.baseline.json. The detector must
 * pass its own eval corpus (fixtures/marketing-duplication/cases.mjs) before
 * the ledger is checked, so a regression in the detector fails loudly.
 */
import { createRequire } from 'node:module';
import { compare, shrink } from './duplicate-literals.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');

export const MARKETING_BASELINE_PATH =
  'scripts/invariants/marketing-duplication.baseline.json';
export const MARKETING_SCOPE = [
  'apps/web/app/(marketing)/',
  'apps/web/app/(home)/',
  'apps/web/components/marketing/',
  'apps/web/components/homepage/',
];
export const WINDOW = 50;
export const MIN_DISTINCT = 20;
const MIN_COPY_WORDS = 4;
const MIN_COPY_CHARS = 24;
const EXCLUDE = /(?:\.test\.|\.spec\.|\.stories\.|__tests__\/|\.d\.ts$)/;
const STYLE_CALLS = new Set(['cn', 'clsx', 'cva', 'twMerge', 'classNames']);
const STYLE_ATTRS = new Set(['className', 'class', 'style', 'href', 'src']);

export function inScope(file, scope = MARKETING_SCOPE) {
  return (
    scope.some(s => file.startsWith(s)) &&
    /\.tsx?$/.test(file) &&
    !EXCLUDE.test(file)
  );
}

const LITERAL_KINDS = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail,
  ts.SyntaxKind.NumericLiteral,
  ts.SyntaxKind.BigIntLiteral,
  ts.SyntaxKind.RegularExpressionLiteral,
]);

function isStyleContext(node) {
  for (let p = node.parent, depth = 0; p && depth < 4; p = p.parent, depth++) {
    if (ts.isJsxAttribute(p)) return STYLE_ATTRS.has(p.name.getText());
    if (ts.isCallExpression(p) && ts.isIdentifier(p.expression))
      return STYLE_CALLS.has(p.expression.text);
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p)) return true;
  }
  return false;
}

export function normalizeCopy(raw) {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < MIN_COPY_CHARS) return null;
  const words = text.split(' ').filter(w => /[A-Za-z]{2,}/.test(w));
  if (words.length < MIN_COPY_WORDS) return null;
  if (/^[a-z0-9:\-/[\]._%#()!&>=~*,@'" ]+$/.test(text) && /[-:]/.test(text))
    return null;
  return text
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalized tokens (with 1-based lines) and copy sentences for one file. */
export function analyze(file, text) {
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const tokens = [];
  const lines = [];
  const copy = new Set();
  const line = pos => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const visit = node => {
    if (ts.isImportDeclaration(node)) return;
    const kind = node.kind;
    if (kind === ts.SyntaxKind.JsxText) {
      const value = node.getText(sf);
      if (!value.trim()) return;
      tokens.push('TEXT');
      lines.push(line(node.getStart(sf)));
      const c = normalizeCopy(value);
      if (c) copy.add(c);
      return;
    }
    if (LITERAL_KINDS.has(kind)) {
      tokens.push('LIT');
      lines.push(line(node.getStart(sf)));
      if (
        kind === ts.SyntaxKind.StringLiteral ||
        kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral
      ) {
        const c = isStyleContext(node) ? null : normalizeCopy(node.text);
        if (c) copy.add(c);
      }
      return;
    }
    const children = node.getChildren(sf);
    if (children.length === 0) {
      if (kind === ts.SyntaxKind.EndOfFileToken) return;
      tokens.push(node.getText(sf));
      lines.push(line(node.getStart(sf)));
      return;
    }
    for (const child of children) visit(child);
  };
  visit(sf);
  return { tokens, lines, copy };
}

const B1 = 1_000_003;
const B2 = 911_382_323;
function pow32(base, exp) {
  let r = 1;
  for (let i = 0; i < exp; i++) r = Math.imul(r, base) >>> 0;
  return r;
}

/** Rolling 64-bit (two 32-bit lanes) hashes of every WINDOW-token run. */
function windowHashes(ids, window) {
  const out = [];
  if (ids.length < window) return out;
  const p1 = pow32(B1, window);
  const p2 = pow32(B2, window);
  let h1 = 0;
  let h2 = 0;
  for (let i = 0; i < ids.length; i++) {
    h1 = (Math.imul(h1, B1) + ids[i]) >>> 0;
    h2 = (Math.imul(h2, B2) + ids[i]) >>> 0;
    if (i >= window) {
      h1 = (h1 - Math.imul(ids[i - window], p1)) >>> 0;
      h2 = (h2 - Math.imul(ids[i - window], p2)) >>> 0;
    }
    if (i >= window - 1) out.push(`${h1.toString(36)}.${h2.toString(36)}`);
  }
  return out;
}

function distinctCount(ids, start, window) {
  const seen = new Set();
  for (let i = start; i < start + window; i++) seen.add(ids[i]);
  return seen.size;
}

/**
 * { 'marketing-sections': { file: dupLines }, 'marketing-copy': { file: n } }
 * plus the clone pairs behind the section counts (for reports).
 */
export function detect(
  files,
  read,
  { window = WINDOW, minDistinct = MIN_DISTINCT } = {}
) {
  const intern = new Map();
  const perFile = [];
  for (const file of files) {
    const { tokens, lines, copy } = analyze(file, read(file));
    const ids = tokens.map(t => {
      let id = intern.get(t);
      if (id === undefined) {
        id = intern.size + 1;
        intern.set(t, id);
      }
      return id;
    });
    perFile.push({ file, ids, lines, copy });
  }

  const byHash = new Map();
  for (const [fi, f] of perFile.entries()) {
    const hashes = windowHashes(f.ids, window);
    for (const [start, h] of hashes.entries()) {
      if (distinctCount(f.ids, start, window) < minDistinct) continue;
      let list = byHash.get(h);
      if (!list) byHash.set(h, (list = []));
      if (list.length && list[list.length - 1].fi === fi) continue;
      list.push({ fi, start });
    }
  }

  const dupLines = perFile.map(() => new Set());
  const pairs = new Map();
  for (const list of byHash.values()) {
    const owners = new Set(list.map(o => o.fi));
    if (owners.size < 2) continue;
    for (const { fi, start } of list) {
      const f = perFile[fi];
      for (let i = start; i < start + window; i++) dupLines[fi].add(f.lines[i]);
    }
    const names = [...owners].map(fi => perFile[fi].file).sort();
    for (let a = 0; a < names.length; a++)
      for (let b = a + 1; b < names.length; b++) {
        const key = `${names[a]}\u0000${names[b]}`;
        pairs.set(key, (pairs.get(key) ?? 0) + 1);
      }
  }

  const copyOwners = new Map();
  for (const f of perFile)
    for (const c of f.copy) copyOwners.set(c, (copyOwners.get(c) ?? 0) + 1);

  const sections = {};
  const copy = {};
  for (const [fi, f] of perFile.entries()) {
    if (dupLines[fi].size) sections[f.file] = dupLines[fi].size;
    const n = [...f.copy].filter(c => copyOwners.get(c) > 1).length;
    if (n) copy[f.file] = n;
  }
  return {
    found: { 'marketing-sections': sections, 'marketing-copy': copy },
    pairs: [...pairs.entries()]
      .map(([k, windows]) => {
        const [a, b] = k.split('\u0000');
        return { a, b, windows };
      })
      .sort((x, y) => y.windows - x.windows),
    duplicatedCopy: [...copyOwners.entries()]
      .filter(([, n]) => n > 1)
      .map(([text, files]) => ({ text, files }))
      .sort((x, y) => y.files - x.files),
  };
}

export function totals(found) {
  const sum = obj => Object.values(obj).reduce((n, v) => n + v, 0);
  return {
    sectionFiles: Object.keys(found['marketing-sections']).length,
    sectionLines: sum(found['marketing-sections']),
    copyFiles: Object.keys(found['marketing-copy']).length,
    copySentences: sum(found['marketing-copy']),
  };
}

/** Run the eval corpus; returns failure strings (empty when the detector is sound). */
export function runEval(cases) {
  const failures = [];
  for (const c of cases) {
    const files = Object.keys(c.files);
    const { found } = detect(files, p => c.files[p]);
    const sections = Object.keys(found['marketing-sections']).length > 0;
    const copy = Object.keys(found['marketing-copy']).length > 0;
    if (sections !== c.expect.sections)
      failures.push(
        `${c.id}: expected sections=${c.expect.sections}, got ${sections}`
      );
    if (copy !== c.expect.copy)
      failures.push(`${c.id}: expected copy=${c.expect.copy}, got ${copy}`);
  }
  return failures;
}

/**
 * Check, shrink (--write) or (re)create (--init) the marketing ledger.
 * Returns the process exit code.
 */
export async function runMarketingDuplication({ args, files, read, write }) {
  const { cases } = await import('./fixtures/marketing-duplication/cases.mjs');
  const evalFailures = runEval(cases);
  if (evalFailures.length) {
    for (const f of evalFailures)
      console.error(`marketing-duplication eval: ${f}`);
    return 1;
  }
  const { found, pairs, duplicatedCopy } = detect(
    files.filter(f => inScope(f)),
    read
  );
  const t = totals(found);
  if (args.has('--marketing-report')) {
    console.log(JSON.stringify({ totals: t, pairs, duplicatedCopy }, null, 2));
    return 0;
  }
  if (args.has('--init')) {
    write(
      MARKETING_BASELINE_PATH,
      `${JSON.stringify({ schema: 'jovie-marketing-duplication-ledger/v1', rule: 'Shrink-only. Never add a row; move the copied section into one shared component fed by data instead (JOV-17658).', totals: t, ledger: found }, null, 2)}\n`
    );
    console.log(`marketing-duplication: ledger written (${JSON.stringify(t)})`);
    return 0;
  }
  const body = JSON.parse(read(MARKETING_BASELINE_PATH));
  if (args.has('--write')) {
    const ledger = shrink(found, body.ledger);
    write(
      MARKETING_BASELINE_PATH,
      `${JSON.stringify({ ...body, totals: totals(ledger), ledger }, null, 2)}\n`
    );
    console.log('marketing-duplication: ledger shrunk');
    return 0;
  }
  const { violations, shrinkable } = compare(found, body.ledger);
  for (const s of shrinkable)
    console.log(
      `marketing-duplication: ${s.file} (${s.scan}) is down to ${s.now} from ${s.allowed}; run duplicate-literals.mjs --write to lock it in`
    );
  if (violations.length) {
    for (const v of violations) {
      const partners = pairs
        .filter(p => p.a === v.file || p.b === v.file)
        .slice(0, 3)
        .map(p => (p.a === v.file ? p.b : p.a));
      const unit =
        v.scan === 'marketing-sections'
          ? 'duplicated section line(s)'
          : 'copy sentence(s) also used in another marketing file';
      console.error(
        `marketing-duplication: ${v.file} has ${v.count} ${unit}, ledger allows ${v.allowed}.${partners.length && v.scan === 'marketing-sections' ? ` Overlaps: ${partners.join(', ')}.` : ''} Reuse one shared section fed by data instead of copying it (JOV-17658). Inspect with: node scripts/invariants/duplicate-literals.mjs --marketing-report`
      );
    }
    return 1;
  }
  console.log(
    `marketing-duplication: no new duplication (${t.sectionLines} section lines in ${t.sectionFiles} files, ${t.copySentences} copy sentences in ${t.copyFiles} files baselined).`
  );
  return 0;
}
