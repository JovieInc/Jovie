#!/usr/bin/env node
/**
 * Capture a piece of founder design feedback, wherever it was given (chat,
 * Pen, Linear, PR review, a code comment).
 *
 *   node scripts/anti-slop/capture.mjs add --quote "<Tim's words>" --ref <where> \
 *     [--date YYYY-MM-DD] [--scope marketing,copy] [--by "Tim White"] [--rule ASR-NNN | --candidate] [--dry-run]
 *   node scripts/anti-slop/capture.mjs harvest     capture every uncaptured quoted note on homepage/marketing
 *   node scripts/anti-slop/capture.mjs list        captured notes that are not rules yet, with a suggested tier
 *   node scripts/anti-slop/capture.mjs baseline --write   shrink the citation baseline
 *
 * A note that restates a registered rule is added to that rule's
 * source.quotes (corroboration: the rule gets stronger, no duplicate). A new
 * note becomes a `captured` row in the design learning ledger; the ledger's
 * lifecycle (DESIGN_LEARNING_LEDGER.md) turns it into a registry rule with a
 * check. Exit code 0 means the note is captured.
 */
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CITATION_BASELINE_PATH,
  citationCoverage,
  FEEDBACK_ROOT,
  harvestCitations,
  LEDGER_PATH,
  ledgerContentHash,
  normalizeQuote,
  readLedger,
  sha256,
} from './founder-feedback.mjs';

const REGISTRY = 'docs/design-system/anti-slop-rules.json';
const STOP = new Set(
  'the and for with that this are was but not you your our its use any all can has have just more less from into onto than then them they its lets make sure please one'.split(
    ' '
  )
);
const OPEN_STAGES = new Set([
  'captured',
  'classified',
  'corroborated',
  'conflict-checked',
  'proposed',
  'accepted',
]);

function words(text) {
  return new Set(
    normalizeQuote(text)
      .split(' ')
      .filter(word => word.length > 2 && !STOP.has(word))
  );
}

function knownWords(rule) {
  return words(
    [
      rule.title,
      rule.statement,
      rule.source?.quote ?? '',
      ...(rule.source?.quotes ?? []).map(entry => entry.quote),
    ].join(' ')
  );
}

/**
 * The registered rule this note restates, if any: at least three quarters of
 * the note's words (and at least two) must already be in the rule. A short
 * note can't ride on two words many rules share, like the brand or "rule".
 */
export function matchRule(reg, quote) {
  const said = words(quote);
  let best = null;
  for (const rule of reg.rules) {
    const known = knownWords(rule);
    const shared = [...said].filter(word => known.has(word)).length;
    const score = said.size ? shared / said.size : 0;
    if (shared >= 2 && score >= 0.75 && (!best || score > best.score))
      best = { id: rule.id, score };
  }
  return best;
}

/** How the note would most likely be enforced. The classifier stage decides. */
export function suggestTier(quote) {
  const text = normalizeQuote(quote);
  if (
    /\b(?:lines?|wrap|overflow|clip(?:ped)?|px|height|width|align(?:ed)?|viewport|mobile|scroll|cropp?ed?)\b/u.test(
      text
    )
  )
    return 'invariant';
  if (/\b(?:never|ever|no|ban|always|only|dont|don t|must)\b/u.test(text))
    return 'lint';
  if (
    /\b(?:feel|premium|apple|smooth|subtle|suble|polish(?:ed)?|slop|clean|quiet|cinematic|taste|vibe)\b/u.test(
      text
    )
  )
    return 'guardrail';
  return 'principle';
}

export function ruleKeyFor(quote) {
  return [...words(quote)].slice(0, 6).join('-') || 'founder-note';
}

/** A `captured` design learning ledger row (learning-ledger.ts schema v1). */
export function ledgerRow({ quote, ref, date, scope, now, root }) {
  const ruleKey = ruleKeyFor(quote);
  const statement = quote.trim();
  const designMd = join(root, 'DESIGN.md');
  return {
    schemaVersion: 1,
    entryId: `${ruleKey}-${date}`,
    contentHash: ledgerContentHash({ ruleKey, statement, scope }),
    ruleKey,
    stage: 'captured',
    stageHistory: [{ stage: 'captured', at: now, reviewer: 'capture-cli' }],
    authority: /\b(?:canonical|always|ban|global|never|ever)\b/iu.test(quote)
      ? 'founder-global'
      : 'candidate',
    scope,
    confidence: 0.5,
    statement,
    originalPrompt: statement,
    transcriptExcerpt: statement,
    transcriptDigest: sha256(statement),
    targetRoot: scope[0],
    componentIdentity: ref,
    founderOutcome: 'pending',
    evidence: [
      { kind: 'prompt', ref, digest: sha256(statement), capturedAt: now },
    ],
    evidenceGaps: [
      'Captured from the founder note alone; no before/after screenshot pair, so visual proof is not claimed.',
    ],
    independentSurfaceKeys: [],
    conflictCheck: {
      designMdDigest: sha256(
        existsSync(designMd) ? readFileSync(designMd, 'utf8') : ''
      ),
      registryDigests: [sha256(readFileSync(join(root, REGISTRY), 'utf8'))],
      conflicts: [],
    },
    modelReviews: [],
    enforcementRefs: [],
    rollback:
      'Captured only, nothing enforced. Reject or supersede it in a later row; this row stays as provenance.',
    supersedesEntryId: null,
    capturedAt: now,
    updatedAt: now,
  };
}

function formatJson(root, rel) {
  const biome = join(root, 'node_modules/.bin/biome');
  if (existsSync(biome))
    spawnSync(biome, ['format', '--write', rel], {
      cwd: root,
      stdio: 'ignore',
    });
}

/**
 * Capture one note. Returns what happened, for the CLI and for tests.
 * @param {{ quote?: string, ref?: string, date?: string, scope?: string[], by?: string, dryRun?: boolean, rule?: string, candidate?: boolean }} note
 * @param {string} [root]
 * @param {string} [now]
 */
export function capture(
  {
    quote,
    ref,
    date,
    scope = ['marketing'],
    by = 'Tim White',
    dryRun = false,
    rule: ruleId,
    candidate = false,
  },
  root = FEEDBACK_ROOT,
  now = new Date().toISOString()
) {
  if (!quote || normalizeQuote(quote).length < 3)
    throw new Error('--quote required');
  if (!ref) throw new Error('--ref required (where the note was given)');
  const day = date ?? now.slice(0, 10);
  const regPath = join(root, REGISTRY);
  const reg = JSON.parse(readFileSync(regPath, 'utf8'));
  if (candidate && ruleId) throw new Error('choose --candidate or --rule');
  if (ruleId && !reg.rules.some(item => item.id === ruleId))
    throw new Error(`--rule ${ruleId} is not in the registry`);
  const match = candidate
    ? null
    : ruleId
      ? { id: ruleId }
      : matchRule(reg, quote);
  if (match) {
    const rule = reg.rules.find(item => item.id === match.id);
    const quotes = rule.source.quotes ?? [];
    const said = normalizeQuote(quote);
    const known = [rule.source.quote ?? '', ...quotes.map(q => q.quote)].some(
      text => normalizeQuote(text) === said
    );
    if (!known && !dryRun) {
      rule.source.quotes = [...quotes, { quote, date: day, ref, by }];
      writeFileSync(regPath, `${JSON.stringify(reg, null, 2)}\n`);
      formatJson(root, REGISTRY);
    }
    return {
      outcome: known ? 'already-captured' : 'corroborated',
      id: match.id,
    };
  }
  const row = ledgerRow({ quote, ref, date: day, scope, now, root });
  if (candidate) row.authority = 'candidate';
  const ledger = readLedger(root);
  const existing = ledger.find(e => e.contentHash === row.contentHash);
  if (existing) return { outcome: 'already-captured', id: existing.entryId };
  if (ledger.some(e => e.entryId === row.entryId))
    row.entryId += `-${row.contentHash.slice(-12)}`;
  if (!dryRun)
    appendFileSync(join(root, LEDGER_PATH), `${JSON.stringify(row)}\n`);
  return { outcome: 'captured', id: row.entryId, tier: suggestTier(quote) };
}

export function openCandidates(root = FEEDBACK_ROOT) {
  return readLedger(root)
    .filter(entry => OPEN_STAGES.has(entry.stage))
    .map(entry => ({
      id: entry.entryId,
      stage: entry.stage,
      tier: suggestTier(entry.originalPrompt),
      quote: entry.originalPrompt,
    }));
}

function parse(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--candidate') opts.candidate = true;
    else if (arg === '--write') opts.write = true;
    else if (arg.startsWith('--')) opts[arg.slice(2)] = argv[(i += 1)];
  }
  if (opts.scope) opts.scope = opts.scope.split(',').filter(Boolean);
  return opts;
}

/** @param {string[]} argv */
function main(argv) {
  const [cmd, ...rest] = argv;
  const opts = parse(rest);
  if (cmd === 'add') {
    const result = capture(opts);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  }
  if (cmd === 'harvest') {
    for (const note of harvestCitations()) {
      const result = capture({
        quote: note.quote,
        ref: note.file,
        date: note.date,
        dryRun: opts.dryRun,
      });
      process.stdout.write(
        `${note.file}:${note.line} ${JSON.stringify(result)}\n`
      );
    }
    return 0;
  }
  if (cmd === 'list') {
    for (const c of openCandidates())
      process.stdout.write(
        `${c.id} [${c.stage}] suggested ${c.tier}: ${c.quote}\n`
      );
    return 0;
  }
  if (cmd === 'baseline' && opts.write) {
    const reg = JSON.parse(readFileSync(join(FEEDBACK_ROOT, REGISTRY), 'utf8'));
    const { fresh, uncaptured } = citationCoverage(reg);
    if (fresh.length) {
      process.stderr.write(
        'baseline only shrinks: capture new notes instead\n'
      );
      return 1;
    }
    const keep = uncaptured.map(({ file, key, date }) => ({ file, key, date }));
    writeFileSync(
      join(FEEDBACK_ROOT, CITATION_BASELINE_PATH),
      `${JSON.stringify({ note: 'Quoted founder notes on homepage/marketing that predate the capture ratchet. Shrink only: capture them with scripts/anti-slop/capture.mjs.', uncaptured: keep }, null, 2)}\n`
    );
    return 0;
  }
  process.stderr.write(
    'usage: capture.mjs add|harvest|list|baseline --write\n'
  );
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exit(main(process.argv.slice(2)));
