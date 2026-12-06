/**
 * Founder design feedback becomes rules, not comments.
 *
 * Agents encode Tim's design notes as code comments such as
 * `(Tim, 2026-11-29: "no grid lines ever")`. A note that only lives in a
 * comment guards one file and is forgotten everywhere else. This module finds
 * every such quoted note on homepage and marketing surfaces and requires it to
 * be captured: either as a quote on a rule in the anti-slop registry
 * (docs/design-system/anti-slop-rules.json) or as a row in the design
 * learning ledger (docs/design-system/design-learning-ledger.jsonl), where the
 * lifecycle turns it into a rule with a check. Notes captured before this
 * ratchet existed are listed in the baseline, which only shrinks.
 *
 * It also holds the registry checks for tiers and origin quotes, so the
 * registry says, for every rule, how it is enforced and whose words it came
 * from. Register a note: node scripts/anti-slop/capture.mjs add --quote ...
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FEEDBACK_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const LEDGER_PATH = 'docs/design-system/design-learning-ledger.jsonl';
export const CITATION_BASELINE_PATH =
  'scripts/anti-slop/founder-citations.baseline.json';
/** Homepage and marketing sources, plus the unit tests that guard them. */
export const CITATION_ROOTS = Object.freeze([
  'apps/web/components/homepage',
  'apps/web/components/marketing',
  'apps/web/components/site',
  'apps/web/app/(home)',
  'apps/web/app/(marketing)',
  'apps/web/tests/unit/marketing',
]);
const SOURCE_FILE = /\.(?:css|[cm]?[jt]sx?)$/u;
/** Rules added after this id must carry the founder's own words. */
export const QUOTE_REQUIRED_AFTER = 48;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const HEAD =
  /(?:\(\s*Tim,?\s+(?:direction\s+)?(\d{4}-\d{2}-\d{2})[^:"()\n]{0,30}:\s*|\bTim\s*\((\d{4}-\d{2}-\d{2})\)\s*:\s*)(?=")/gu;
const QUOTE = /^"([^"]{3,400})"/u;
const NEXT_QUOTE = /^\s*(?:,|;|and)\s*(?=")/u;

/** Lowercase words only, so a reflowed or re-punctuated quote still matches. */
export function normalizeQuote(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, ' ')
    .trim();
}

/** The first six words identify a quote across files and line wraps. */
export function quoteKey(text) {
  return normalizeQuote(text).split(' ').slice(0, 6).join(' ');
}

/** Comment markers at line starts are removed so a wrapped quote reads whole. */
function stripCommentMargins(text) {
  return text.replace(/\n[ \t]*(?:\*+(?!\/)|\/\/+)[ \t]?/gu, '\n');
}

/** Every quoted founder note in one file's text. */
export function citationsInText(text, file) {
  const body = stripCommentMargins(text.replaceAll('\r\n', '\n'));
  const found = [];
  HEAD.lastIndex = 0;
  for (let head = HEAD.exec(body); head; head = HEAD.exec(body)) {
    const date = head[1] ?? head[2];
    const line = body.slice(0, head.index).split('\n').length;
    let rest = body.slice(head.index + head[0].length);
    for (let quote = QUOTE.exec(rest); quote; quote = QUOTE.exec(rest)) {
      const words = quote[1].replace(/\s+/gu, ' ').trim();
      if (normalizeQuote(words).split(' ').length >= 3)
        found.push({ file, line, date, quote: words, key: quoteKey(words) });
      rest = rest.slice(quote[0].length);
      const joiner = NEXT_QUOTE.exec(rest);
      if (!joiner) break;
      rest = rest.slice(joiner[0].length);
    }
  }
  return found;
}

function sourceFiles(root, rel) {
  const abs = join(root, rel);
  if (!existsSync(abs)) return [];
  return readdirSync(abs, { recursive: true, encoding: 'utf8' })
    .filter(name => SOURCE_FILE.test(name) && !name.includes('node_modules'))
    .map(name => `${rel}/${name.replaceAll('\\', '/')}`)
    .sort();
}

export function harvestCitations(root = FEEDBACK_ROOT, roots = CITATION_ROOTS) {
  return roots.flatMap(rel =>
    sourceFiles(root, rel).flatMap(file =>
      citationsInText(readFileSync(join(root, file), 'utf8'), file)
    )
  );
}

/** Quotes already captured in the registry (source.quote, source.quotes). */
export function registryQuotes(reg) {
  return (reg.rules ?? []).flatMap(rule => [
    ...(rule.source?.quote ? [{ id: rule.id, quote: rule.source.quote }] : []),
    ...(rule.source?.quotes ?? []).map(entry => ({
      id: rule.id,
      quote: entry.quote,
    })),
  ]);
}

export function readLedger(root = FEEDBACK_ROOT) {
  const path = join(root, LEDGER_PATH);
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(line => line.trim())
    .map(line => JSON.parse(line));
}

/** Where a note is captured: the rule id, the ledger entry id, or null. */
export function capturedBy(citation, reg, ledger) {
  const said = normalizeQuote(citation.quote);
  const covers = quote => {
    const known = new Set(normalizeQuote(quote).split(' '));
    return (
      said.split(' ').every(word => known.has(word)) ||
      said.includes(quoteKey(quote))
    );
  };
  const rule = registryQuotes(reg).find(entry => covers(entry.quote));
  if (rule) return rule.id;
  const row = ledger.find(entry => covers(entry.originalPrompt ?? ''));
  return row ? row.entryId : null;
}

export function readCitationBaseline(root = FEEDBACK_ROOT) {
  const path = join(root, CITATION_BASELINE_PATH);
  if (!existsSync(path)) return [];
  return JSON.parse(readFileSync(path, 'utf8')).uncaptured ?? [];
}

const baselineId = entry => `${entry.file}\u0000${entry.key}`;

/** Uncaptured notes now, compared with the shrink-only baseline. */
export function citationCoverage(reg, root = FEEDBACK_ROOT) {
  const ledger = readLedger(root);
  const uncaptured = harvestCitations(root).filter(
    citation => !capturedBy(citation, reg, ledger)
  );
  const allowed = new Set(readCitationBaseline(root).map(baselineId));
  const current = new Set(uncaptured.map(baselineId));
  return {
    uncaptured,
    fresh: uncaptured.filter(citation => !allowed.has(baselineId(citation))),
    stale: readCitationBaseline(root).filter(
      entry => !current.has(baselineId(entry))
    ),
  };
}

export function checkCitations(reg, root = FEEDBACK_ROOT) {
  const { fresh, stale } = citationCoverage(reg, root);
  return [
    ...fresh.map(
      c =>
        `${c.file}:${c.line}: Tim's note "${c.quote}" (${c.date}) is not a captured design rule. Run: node scripts/anti-slop/capture.mjs add --date ${c.date} --ref ${c.file} --quote ${JSON.stringify(c.quote)}`
    ),
    ...stale.map(
      entry =>
        `${CITATION_BASELINE_PATH}: "${entry.key}" in ${entry.file} is captured or gone; run node scripts/anti-slop/capture.mjs baseline --write (shrink only)`
    ),
  ];
}

/** The registry's tier must match how the rule's check actually runs. */
export function tierError(reg, tier, enforcement) {
  if (!(reg.tierValues ?? []).includes(tier))
    return `tier must be one of ${(reg.tierValues ?? []).join(', ')}`;
  const kind = enforcement?.kind ?? '';
  const expected =
    kind === 'human'
      ? ['principle']
      : kind === 'vision' || kind === 'human+vision'
        ? ['guardrail']
        : ['lint', 'invariant'];
  if (!expected.includes(tier))
    return `tier ${tier} does not match kind ${kind} (expected ${expected.join(' or ')})`;
  if (
    tier === 'invariant' &&
    !/\.spec\.[cm]?[jt]sx?\b/u.test(enforcement.check)
  )
    return 'invariant tier needs a rendered check (a Playwright .spec file)';
  return null;
}

/** Origin quotes: required on new rules, well formed wherever present. */
export function founderSourceErrors(rule, at) {
  const errors = [];
  const source = rule.source ?? {};
  const number = Number(/^ASR-(\d{3})$/u.exec(rule.id ?? '')?.[1] ?? 0);
  if (number > QUOTE_REQUIRED_AFTER && !source.quote)
    errors.push(`${at}: source.quote (the founder's own words) required`);
  if (source.quote !== undefined && normalizeQuote(source.quote).length < 3)
    errors.push(`${at}: source.quote must be the founder's words`);
  for (const [index, entry] of (source.quotes ?? []).entries()) {
    if (
      !entry?.quote ||
      normalizeQuote(entry.quote).length < 3 ||
      !DATE.test(entry.date ?? '') ||
      !entry.ref
    )
      errors.push(`${at}: source.quotes[${index}] needs quote, date, ref`);
  }
  return errors;
}

/** Same payload and hash as designLearningContentHash in learning-ledger.ts. */
export function ledgerContentHash({ ruleKey, statement, scope }) {
  const payload = JSON.stringify({
    ruleKey,
    statement: statement.trim(),
    scope: [...scope].sort((a, b) => a.localeCompare(b)),
  });
  return `sha256:${createHash('sha256').update(payload).digest('hex')}`;
}

export function sha256(text) {
  return `sha256:${createHash('sha256').update(text).digest('hex')}`;
}
