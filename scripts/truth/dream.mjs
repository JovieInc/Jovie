#!/usr/bin/env node
// The dream pass. Re-reads the company truth and everything Tim has said
// that the repo kept, with the strongest sanctioned model, and asks: what did Tim
// say that we never shipped, which of his constraints are we ignoring, and
// what would shipping each change? Findings are validated deterministically
// (the quote must really be his, nothing may soften a founder line toward
// the median), ranked, and routed: correctness work becomes Codex issues,
// taste/spend/outbound becomes one ranked list for Tim. Findings Tim rejects
// (cancelled issues) are never suggested again and count as eval failures.
//
// Model: routing.json caller `dev.evals` (Workers AI relay, WORKERS_AI_TOKEN),
// the sanctioned route for CI model calls (JOV-10091: never a subscription CLI).
// api-budget: cloudflare-api 60/hr - event-triggered runs only, one call per run
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import { routeFor as relayRoute } from '../output-quality/judge-core.mjs';
import {
  buildPrompt,
  dream,
  parseModelOutput,
  repoMap,
} from './dream-model.mjs';
import { loadTruth } from './registry.mjs';

export const ROUTE_ID = 'dev.evals';
export { buildPrompt, dream, parseModelOutput, repoMap };

export const MAX_FINDINGS = 10;
const KINDS = new Set([
  'unshipped',
  'ignored-constraint',
  'contradiction',
  'missing-truth',
]);

// --- corpus ---------------------------------------------------------------

const QUOTE = /["“]([^"”]{6,240})["”]/g;
const FOUNDER = /\b(EVENT|Tim|founder)\b/i;
const DATE = /\b(20\d\d-\d\d-\d\d)\b/;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.md')) out.push(p);
  }
  return out;
}

// Lines in canon and product docs that carry Tim's quoted words with a date.
export function harvestQuotes(files, read = f => readFileSync(f, 'utf8')) {
  const quotes = [];
  for (const file of files) {
    const lines = read(file).split('\n');
    lines.forEach((line, i) => {
      const window = lines.slice(Math.max(0, i - 2), i + 1).join(' ');
      if (!FOUNDER.test(window)) return;
      // The quote's own line wins over a nearby header date (a "Last updated"
      // line above a quote is not when Tim said it).
      const date = [line, lines[i - 1] ?? '', lines[i - 2] ?? '']
        .map(l => l.match(DATE)?.[1])
        .find(Boolean);
      for (const m of line.matchAll(QUOTE))
        quotes.push({
          text: m[1],
          date: date ?? null,
          where: `${file}:${i + 1}`,
        });
    });
  }
  return quotes;
}

export function buildCorpus({ truth, extra = [], files }) {
  const quotes = [];
  for (const e of truth.entries)
    for (const w of e.words ?? [])
      quotes.push({ text: w.text, date: w.date, where: e.id });
  quotes.push(...harvestQuotes(files), ...extra);
  return quotes;
}

// --- validation -----------------------------------------------------------

const norm = s =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// Phrases that pull a founder line toward the median. A finding that leans on
// one of these is averaging us out and is dropped.
const AVERAGING = [
  /industry[- ]standard/i,
  /best practices?/i,
  /\bmost (?:companies|startups|users|apps)\b/i,
  /\bconventional\b/i,
  /\bmainstream\b/i,
  /\b(?:tone|water) (?:it )?down\b/i,
  /\bsoften\b/i,
  /\bmore (?:generic|neutral|broadly appealing)\b/i,
  /\bplay it safe\b/i,
  /\bcompromise\b/i,
];
const SPEND =
  /\b(pric(?:e|ing)|pay(?:ment|s)?|spend|budget|subscription|purchase|buy|upgrade (?:the )?plan|\$\d)/i;
const OUTBOUND =
  /\b(e-?mail (?:users|customers|artists|people)|outreach|cold|dm\b|post (?:to|on)|publish|tweet|announce|send (?:to|an?) (?:users|customers|press))/i;

export const fingerprint = f =>
  createHash('sha1')
    .update(`${f.kind}|${norm(f.quote)}`)
    .digest('hex')
    .slice(0, 10);

export function quoteInCorpus(quote, corpus) {
  const q = norm(quote);
  if (q.length < 6) return null;
  return (
    corpus.find(
      c =>
        norm(c.text).includes(q) ||
        (q.includes(norm(c.text)) && norm(c.text).length > 12)
    ) ?? null
  );
}

// A truth line says what Tim decided, so only his explicit yes writes one.
const TRUTH_FILE = /\b(?:truth (?:file|line)s?|truth\.jsonl|TRUTH\.md)\b/i;
const touchesTruth = f =>
  f.kind === 'missing-truth' ||
  TRUTH_FILE.test(`${f.title} ${f.change}`) ||
  (f.implies ?? []).some(p =>
    /canon\/(?:truth\.jsonl|TRUTH\.md)$/u.test(p?.path ?? p)
  );

// Deterministic route: anything that spends, speaks for us or adds to the
// truth is Tim's, whatever the model said; taste stays Tim's; the rest is
// correctness.
export function routeFor(f) {
  const text = `${f.title} ${f.change}`;
  if (touchesTruth(f)) return 'tim:truth';
  if (SPEND.test(text)) return 'tim:spend';
  if (OUTBOUND.test(text)) return 'tim:outbound';
  if (f.route === 'taste') return 'tim:taste';
  return 'codex';
}

export function validateFindings(raw, corpus, { rejected = new Set() } = {}) {
  const kept = [];
  const dropped = [];
  for (const f of Array.isArray(raw) ? raw : []) {
    const why = [];
    if (!KINDS.has(f?.kind)) why.push('unknown kind');
    if (!f?.title || !f?.change) why.push('missing title or change');
    const source = quoteInCorpus(f?.quote, corpus);
    if (!source) why.push("quote not found in Tim's words");
    if (AVERAGING.some(r => r.test(`${f?.title} ${f?.change} ${f?.why ?? ''}`)))
      why.push('averages toward the median');
    const fp = f && fingerprint(f);
    if (fp && rejected.has(fp)) why.push('Tim already rejected this');
    if (why.length) {
      dropped.push({ finding: f, why });
      continue;
    }
    kept.push({
      ...f,
      // Show Tim the words as the source has them, never the model's splice.
      quote: source.text,
      date: source.date ?? f.date ?? null,
      where: source.where,
      route: routeFor(f),
      fingerprint: fp,
      score: Number(f.upside ?? 1) * Number(f.confidence ?? 0.5),
      implies: (f.implies ?? []).map(p => ({ path: p, exists: existsSync(p) })),
    });
  }
  const seen = new Set();
  const ranked = kept
    .sort((a, b) => b.score - a.score)
    .filter(f => !seen.has(f.fingerprint) && seen.add(f.fingerprint))
    .slice(0, MAX_FINDINGS);
  return { ranked, dropped };
}

// --- routing ----------------------------------------------------------------

export function codexIssue(f) {
  return {
    title: `[Jovie] ${f.title} (Codex) [dream:${f.fingerprint}]`,
    description: [
      `Tim said: "${f.quote}" (${f.date ?? 'undated'}, ${f.where})`,
      '',
      `Change: ${f.change}`,
      f.implies.length
        ? `Touches: ${f.implies.map(i => `\`${i.path}\`${i.exists ? '' : ' (new)'}`).join(', ')}`
        : '',
      '',
      '## Definition of done',
      '- The change ships on main and the pages above show it.',
      "- Cancel this issue if Tim's words don't mean this; the dream pass will not suggest it again and records it as an eval case.",
      "- Never edit `canon/truth.jsonl` for this: truth lines change only on Tim's explicit yes.",
      '',
      `Filed by the dream pass (${f.kind}).`,
    ].join('\n'),
  };
}

export function timIssue(findings, runLabel) {
  return {
    title: `Dream pass: ${findings.length} calls for Tim [dream:tim-list]`,
    description: [
      `Ranked by upside. Each line is something you said that we haven't acted on. ${runLabel}`,
      '',
      ...findings.map(
        (f, i) =>
          `${i + 1}. **${f.title}** (${f.route.replace('tim:', '')}): ${f.change}\n   You said "${f.quote}" (${f.date ?? 'undated'}).`
      ),
      '',
      '## Definition of done',
      '- Each line is answered (yes ships it, no cancels it and teaches the dream pass).',
    ].join('\n'),
  };
}

async function linear() {
  return import('../lib/linear-issue-intake.mjs');
}

// Fingerprints of dream issues Tim (or anyone) cancelled: rejected findings.
export async function fetchRejected({
  apiKey = process.env.LINEAR_API_KEY,
} = {}) {
  if (!apiKey)
    return { ok: false, rejected: new Set(), reason: 'missing_linear_api_key' };
  const { linearGraphql, JOVIE_TEAM_ID } = await linear();
  const res = await linearGraphql(
    {
      query: `query Rejected($team: ID!) { issues(filter: { team: { id: { eq: $team } }, title: { contains: "[dream:" }, state: { type: { eq: "canceled" } } }, first: 250) { nodes { title } } }`,
      variables: { team: JOVIE_TEAM_ID },
      apiKey,
    },
    'dream_rejected'
  );
  const rejected = new Set();
  for (const n of res.data?.issues?.nodes ?? []) {
    const m = n.title.match(/\[dream:([0-9a-f]{10})\]/);
    if (m) rejected.add(m[1]);
  }
  return { ok: res.ok, rejected, reason: res.reason };
}

export function loadEvalRejections(
  path = new URL('./evals/cases.jsonl', import.meta.url)
) {
  const rejected = new Set();
  for (const line of readFileSync(path, 'utf8').split('\n').filter(Boolean)) {
    const c = JSON.parse(line);
    if (c.source === 'tim-rejected' && c.finding)
      rejected.add(fingerprint(c.finding));
  }
  return rejected;
}

async function route(ranked, { dryRun, runLabel }) {
  const codex = ranked.filter(f => f.route === 'codex');
  const tim = ranked.filter(f => f.route !== 'codex');
  if (dryRun)
    return {
      codex: codex.map(codexIssue),
      tim: tim.length ? timIssue(tim, runLabel) : null,
    };
  const { upsertLinearIssueByTitleFingerprint } = await linear();
  const filed = [];
  for (const f of codex) {
    const issue = codexIssue(f);
    filed.push(
      await upsertLinearIssueByTitleFingerprint({
        fingerprint: `[dream:${f.fingerprint}]`,
        ...issue,
        priority: 3,
        createStateName: 'Todo',
        reopenTerminal: false,
      })
    );
  }
  if (tim.length) {
    const issue = timIssue(tim, runLabel);
    filed.push(
      await upsertLinearIssueByTitleFingerprint({
        fingerprint: '[dream:tim-list]',
        ...issue,
        priority: 2,
        reopenTerminal: true,
      })
    );
  }
  return { filed };
}

// --- launch gate ------------------------------------------------------------

const FRONTIER = /^(anthropic|openai|google):/;

// Families whose `latest` moved between two capacity registries.
export function frontierLaunches(before, after) {
  const a = before?.modelFamilies?.families ?? {};
  const b = after?.modelFamilies?.families ?? {};
  return Object.entries(b)
    .filter(
      ([k, f]) =>
        FRONTIER.test(k) && a[k]?.latest && f.latest && a[k].latest !== f.latest
    )
    .map(([family, f]) => ({ family, from: a[family].latest, to: f.latest }));
}

// --- main -----------------------------------------------------------------

function arg(name, fallback = null) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
}

function gate() {
  const before = JSON.parse(readFileSync(arg('--gate'), 'utf8'));
  const after = JSON.parse(readFileSync('ops/registry/capacity.json', 'utf8'));
  const launches = frontierLaunches(before, after);
  const out = {
    launch: launches.length > 0,
    launches,
    reason: launches.length
      ? `launch: ${launches.map(l => l.to).join(', ')}`
      : 'canon change',
  };
  console.log(JSON.stringify(out));
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `launch=${out.launch}\nreason=${out.reason}\nlaunches=${JSON.stringify(launches)}\n`
    );
  }
}

async function main() {
  if (arg('--gate')) return gate();
  const dryRun = process.argv.includes('--dry-run');
  const model = arg('--model', relayRoute(ROUTE_ID).model);
  const reason = arg('--reason', process.env.DREAM_REASON || 'manual');
  const launches = JSON.parse(process.env.DREAM_LAUNCHES || '[]');
  const truth = loadTruth();
  const extra = [];
  const corpusFile = arg('--corpus');
  if (corpusFile)
    for (const l of readFileSync(corpusFile, 'utf8')
      .split('\n')
      .filter(Boolean))
      extra.push(JSON.parse(l));
  const files = [...walk('canon'), ...walk('docs/product')];
  const corpus = buildCorpus({ truth, extra, files });
  const notes = [];
  if (!corpusFile)
    notes.push(
      'gbrain: not read from CI (read only, no CI access); pass an export with --corpus'
    );

  const rejectedFromLinear = await fetchRejected();
  if (!rejectedFromLinear.ok)
    notes.push(`rejections: ${rejectedFromLinear.reason}`);
  const rejected = new Set([
    ...loadEvalRejections(),
    ...rejectedFromLinear.rejected,
  ]);

  const modelOutput = arg('--model-output');
  const output = modelOutput
    ? readFileSync(modelOutput, 'utf8')
    : await dream(buildPrompt(truth, corpus, repoMap()), { model });
  const { ranked, dropped } = validateFindings(
    parseModelOutput(output),
    corpus,
    { rejected }
  );
  const runLabel = `Run: ${reason}, model ${model}, ${new Date().toISOString().slice(0, 10)}.`;
  const routed = await route(ranked, { dryRun, runLabel });

  const receipt = {
    reason,
    launches,
    model,
    modelRoute: modelOutput ? null : ROUTE_ID,
    corpus: corpus.length,
    kept: ranked.length,
    dropped: dropped.map(d => ({ title: d.finding?.title, why: d.why })),
    codex: ranked.filter(f => f.route === 'codex').length,
    tim: ranked.filter(f => f.route !== 'codex').length,
    notes,
    ...(dryRun ? { preview: routed } : { filed: routed.filed?.map(r => r.ok) }),
  };
  console.log(JSON.stringify(receipt, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Dream pass (${reason})\n\n` +
        (modelOutput
          ? 'Model output fixture'
          : `Model: ${model} via ${ROUTE_ID}`) +
        `\n\n${ranked.map((f, i) => `${i + 1}. ${f.title} → ${f.route}`).join('\n') || 'Nothing new.'}\n\nDropped ${dropped.length}. ${notes.join('; ')}\n`
    );
  }
  if (!dryRun && routed.filed?.some(r => !r.ok)) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(err => {
    console.error(`dream: ${err.message}`);
    process.exit(1);
  });
}
