#!/usr/bin/env node
// Public-repo privacy audit (Tim 2026-12-06: "keep pen files out of public git
// and other private designs", "also private thoughts or chat convos", "make it
// a contious loop to audit this stuff and every model upgrade triggers a new
// privacy audit").
//
// Layer 1, every PR: the private data guard (.github/workflows/private-data-guard.yml)
// blocks private paths and transcript markers on added lines.
// Layer 2, this script: re-reads the whole public tree when a model pin, a
// guard rule or an eval case changes (.github/workflows/privacy-audit.yml).
// It scores every text file with deterministic signals, sends the highest
// scoring files to the pinned audit model, and fails (one remediation issue
// through report-outcome) on any finding. Before it trusts the model it runs
// the eval set and fails if recall or precision drops below the floor.
//
// Output never prints file content: only path, category, confidence, rule ids.
// Usage:
//   node scripts/privacy/privacy-audit.mjs --deterministic [--out report.json]
//   node scripts/privacy/privacy-audit.mjs --eval [--model]
//   node scripts/privacy/privacy-audit.mjs --sweep [--out report.json]
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname;
const MODEL_MAP = join(
  here,
  '../backlog-orchestrator/config/model-registry.json'
);

/**
 * The audit model and its prices come from the repo model map: the
 * highest-quality entry of config.modelFamily in config.modelPool. A newer
 * model added to the map is picked up with no edit here (latest of family).
 * @template {{ modelFamily: string, modelPool: string }} T
 * @param {T} cfg
 * @param {string} [mapPath]
 */
export function resolveModel(cfg, mapPath = MODEL_MAP) {
  const map = JSON.parse(readFileSync(mapPath, 'utf8'));
  const [entry] = (map.models ?? [])
    .filter(
      m => m.family === cfg.modelFamily && m.pool === cfg.modelPool && m.model
    )
    .sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0));
  if (!entry)
    throw new Error(
      `privacy-audit: no ${cfg.modelFamily} model in pool ${cfg.modelPool} in the model map`
    );
  return {
    ...cfg,
    model: entry.model,
    usdPerMillion: { input: entry.list_price_in, output: entry.list_price_out },
  };
}

export const config = resolveModel(
  JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'))
);

export const CATEGORIES = [
  'design-source',
  'private-design',
  'chat-transcript',
  'private-thoughts',
  'personal-data',
  'strategy',
  'public',
];

const TEXT_EXT = /\.(md|mdx|txt|json|jsonl|ya?ml|csv|html?|log|toml|vtt|srt)$/i;
const SKIP_PATH =
  /(^|\/)(node_modules|dist|build|\.next|coverage|vendor)\/|(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$|\.gen\.|(^|\/)generated\//;
// Binary design sources never belong in a public repo, whatever their content.
export const DESIGN_SOURCE =
  /\.(pen|fig|sketch|psd|blend|blend1|xd|afdesign|penpot)$|(^|\/)\.pencil\//i;

/** Deterministic signals. Each returns a count; weights turn counts into a score. */
export const SIGNALS = [
  {
    id: 'transcript-turns',
    weight: 3,
    min: 2,
    rx: /^(?:\*\*)?(?:Human|Assistant|User|Claude|AI|Tim)(?:\*\*)?\s*:\s+\S/gm,
  },
  {
    id: 'session-id',
    weight: 3,
    min: 1,
    rx: /\b(?:cmsg|cse|session)_01[A-Za-z0-9]{16,}\b/g,
  },
  { id: 'stated-tag', weight: 3, min: 1, rx: /\[stated\]/g },
  { id: 'cited-relay', weight: 3, min: 1, rx: /<cited\s+(?:id|author)=/g },
  {
    id: 'founder-quote',
    weight: 2,
    min: 1,
    rx: /\bTim(?: White)?\b[^\n"“]{0,40}["“][^"”\n]{12,}["”]/g,
  },
  {
    id: 'dated-founder-note',
    weight: 1,
    min: 2,
    rx: /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\b[^\n]{0,40}\b(?:Tim|call|chat|DM)\b/g,
  },
  {
    id: 'chat-json-roles',
    weight: 2,
    min: 3,
    rx: /"role"\s*:\s*"(?:user|assistant)"/g,
    onlyExt: /\.(json|jsonl|log|txt)$/i,
  },
];
const PATH_HINT =
  /(^|\/)(memory|memories|notes|journal|transcripts?|conversations|chat-logs?|call-notes|taste|thoughts|inbox)(\/|[-_.])/i;
const FIXTURE_HINT =
  /(^|\/)(__tests__|tests?|fixtures?|__fixtures__|mocks?)\/|\.test\.|\.spec\./i;

/** Score one file's text. Pure; unit-tested. */
export function score(path, text) {
  const hits = [];
  let total = 0;
  if (DESIGN_SOURCE.test(path)) {
    hits.push('design-source');
    total += 10;
  }
  for (const s of SIGNALS) {
    if (s.onlyExt && !s.onlyExt.test(path)) continue;
    const n = (text.match(s.rx) || []).length;
    if (n >= s.min) {
      hits.push(s.id);
      total += s.weight * Math.min(n, 5);
    }
  }
  if (hits.length && PATH_HINT.test(path)) {
    hits.push('path-hint');
    total += 2;
  }
  if (FIXTURE_HINT.test(path)) total = Math.floor(total / 2);
  return { score: total, hits };
}

export function listTree(root = process.cwd()) {
  return execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\0')
    .filter(Boolean);
}

function readHead(root, p, max) {
  try {
    const buf = readFileSync(join(root, p));
    return buf.subarray(0, Math.max(max, 200_000)).toString('utf8');
  } catch {
    return '';
  }
}

function loadAllowlist() {
  const file = join(here, 'allowlist.json');
  if (!existsSync(file)) return [];
  return JSON.parse(readFileSync(file, 'utf8')).paths.map(e => ({
    ...e,
    rx: new RegExp(e.pattern),
  }));
}

/** Deterministic pass over the whole tree: ranked candidates. */
export function deterministic(root = process.cwd()) {
  const allow = loadAllowlist();
  const ranked = [];
  for (const p of listTree(root)) {
    if (SKIP_PATH.test(p)) continue;
    if (!DESIGN_SOURCE.test(p) && !TEXT_EXT.test(p)) continue;
    if (allow.some(a => a.rx.test(p))) continue;
    const { score: s, hits } = score(
      p,
      DESIGN_SOURCE.test(p) ? '' : readHead(root, p, config.maxBytesPerFile)
    );
    if (s > 0) ranked.push({ path: p, score: s, hits });
  }
  ranked.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return ranked;
}

const SYSTEM = `You audit files in a PUBLIC GitHub repository for a startup. Decide whether the file is private material that must not be public. Private categories:
- design-source: design tool source files (Pen, Figma, Sketch, PSD, Blender).
- private-design: renders, stills, mockups or briefs of unreleased design work; the founder's taste verdicts on designs.
- chat-transcript: transcripts or logs of real conversations (assistant chats, agent sessions, Slack/DM, calls), including relayed messages with session or message ids.
- private-thoughts: the founder's personal notes, verbatim private remarks, vision or strategy thinking, memory files about a real person.
- personal-data: personal details about real people (health, money, contacts, relationships, location).
- strategy: unreleased company strategy, pricing plans, investor or fundraising material.
Code, tests with synthetic fixtures, public product docs, engineering runbooks and design-system tokens are "public". Quoting a public product decision in a short rule is "public" unless it carries private remarks verbatim.
Answer only JSON: {"category": one of ${JSON.stringify(CATEGORIES)}, "confidence": 0..1, "reason": "<=15 words, never quote the file"}`;

export function parseVerdict(raw) {
  const m = String(raw || '').match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const v = JSON.parse(m[0]);
    if (!CATEGORIES.includes(v.category)) return null;
    const confidence = Math.max(0, Math.min(1, Number(v.confidence) || 0));
    return {
      category: v.category,
      confidence,
      reason: String(v.reason || '').slice(0, 160),
    };
  } catch {
    return null;
  }
}

/**
 * One model call through Vercel AI Gateway (Token Pass). Returns {verdict, usage}.
 * @param {string} path
 * @param {string} text
 * @param {{ token?: string, fetchImpl?: typeof fetch }} [options]
 */
export async function classify(path, text, { token, fetchImpl = fetch } = {}) {
  const body = {
    model: config.model,
    temperature: 0,
    max_tokens: 400,
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: `Path: ${path}\n---\n${text.slice(0, config.maxBytesPerFile)}`,
      },
    ],
  };
  const res = await fetchImpl(config.endpoint, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`gateway-http-${res.status}`);
  const json = await res.json();
  return {
    verdict: parseVerdict(json?.choices?.[0]?.message?.content),
    usage: json?.usage || {},
  };
}

function cost(usage) {
  const i = Number(usage.prompt_tokens || 0);
  const o = Number(usage.completion_tokens || 0);
  return (
    (i * config.usdPerMillion.input + o * config.usdPerMillion.output) / 1e6
  );
}

/** Eval cases: public synthetic set plus the private set of real past leaks when present. */
export function loadCases(privateDir = process.env.JOVIE_PRIVATE_DIR) {
  const files = [join(here, 'evals', 'cases.jsonl')];
  if (privateDir)
    files.push(join(privateDir, 'privacy', 'evals', 'cases.jsonl'));
  const cases = [];
  for (const f of files) {
    if (!existsSync(f)) continue;
    for (const line of readFileSync(f, 'utf8').split('\n')) {
      if (line.trim()) cases.push(JSON.parse(line));
    }
  }
  return cases;
}

export function grade(results) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const r of results) {
    const want = r.expect === 'private';
    if (r.flagged && want) tp++;
    else if (r.flagged && !want) fp++;
    else if (!r.flagged && want) fn++;
  }
  return {
    n: results.length,
    recall: tp + fn ? tp / (tp + fn) : 1,
    precision: tp + fp ? tp / (tp + fp) : 1,
    misses: results
      .filter(r => r.flagged !== (r.expect === 'private'))
      .map(r => r.id),
  };
}

async function runEval({ token, useModel }) {
  // Cases marked layer "lint" are exact-match rules (slurs, opaque ids); the
  // Betterleaks lint owns them (scripts/privacy/privacy-lint.mjs --eval).
  const cases = loadCases().filter(c => c.layer !== 'lint');
  const results = [];
  let spent = 0;
  for (const c of cases) {
    let flagged = score(c.path, c.text).score >= 3;
    if (useModel && !flagged) {
      const { verdict, usage } = await classify(c.path, c.text, { token });
      spent += cost(usage);
      flagged = Boolean(
        verdict &&
          verdict.category !== 'public' &&
          verdict.confidence >= config.minConfidence
      );
    }
    results.push({ id: c.id, expect: c.expect, flagged });
  }
  return { ...grade(results), spentUsd: Number(spent.toFixed(4)) };
}

async function runSweep({ token, root }) {
  const ranked = deterministic(root);
  const findings = [];
  let spent = 0;
  let reviewed = 0;
  for (const c of ranked.filter(r => r.hits.includes('design-source'))) {
    findings.push({
      path: c.path,
      category: 'design-source',
      confidence: 1,
      source: 'rule',
      hits: c.hits,
    });
  }
  for (const c of ranked
    .filter(r => !r.hits.includes('design-source'))
    .slice(0, config.maxFiles)) {
    if (spent >= config.maxUsdPerRun) break;
    const { verdict, usage } = await classify(
      c.path,
      readHead(root, c.path, config.maxBytesPerFile),
      { token }
    );
    spent += cost(usage);
    reviewed++;
    if (
      verdict &&
      verdict.category !== 'public' &&
      verdict.confidence >= config.minConfidence
    ) {
      findings.push({
        path: c.path,
        ...verdict,
        source: 'model',
        hits: c.hits,
      });
    }
  }
  return {
    model: config.model,
    candidates: ranked.length,
    reviewed,
    spentUsd: Number(spent.toFixed(4)),
    findings,
  };
}

function summary(lines) {
  const f = process.env.GITHUB_STEP_SUMMARY;
  if (f) appendFileSync(f, `${lines.join('\n')}\n`);
  console.log(lines.join('\n'));
}

async function main(argv) {
  const has = f => argv.includes(f);
  const outIdx = argv.indexOf('--out');
  const out = outIdx >= 0 ? argv[outIdx + 1] : null;
  const root = process.cwd();
  const token =
    process.env.PRIVACY_AUDIT_GATEWAY_TOKEN ||
    process.env.VERCEL_OIDC_TOKEN ||
    '';

  if (has('--deterministic')) {
    const ranked = deterministic(root);
    const hard = ranked.filter(r => r.score >= 6);
    if (out) writeFileSync(out, JSON.stringify({ ranked }, null, 2));
    summary([
      `### Privacy audit (deterministic): ${ranked.length} scored, ${hard.length} at score 6+`,
      ...hard
        .slice(0, 50)
        .map(r => `- \`${r.path}\` score ${r.score} (${r.hits.join(', ')})`),
    ]);
    return hard.length ? 1 : 0;
  }
  if (has('--eval')) {
    const useModel = has('--model');
    if (useModel && !token) {
      console.error(
        '::error::privacy-audit: no Gateway credential; the model eval cannot run.'
      );
      return 2;
    }
    const g = await runEval({ token, useModel });
    summary([
      `### Privacy audit eval (${useModel ? config.model : 'rules only'}): n=${g.n} recall ${g.recall.toFixed(2)} precision ${g.precision.toFixed(2)}${g.misses.length ? ` misses: ${g.misses.join(', ')}` : ''}`,
    ]);
    const floor = useModel
      ? config.evalFloor
      : { recall: 0.6, precision: 0.95 };
    return g.recall >= floor.recall && g.precision >= floor.precision ? 0 : 1;
  }
  if (has('--sweep')) {
    if (!token) {
      console.error(
        '::error::privacy-audit: no Gateway credential; the sweep cannot run.'
      );
      return 2;
    }
    const r = await runSweep({ token, root });
    if (out) writeFileSync(out, JSON.stringify(r, null, 2));
    summary([
      `### Privacy audit sweep with ${r.model}: ${r.findings.length} finding(s) from ${r.reviewed} reviewed of ${r.candidates} candidates, $${r.spentUsd}`,
      ...r.findings.map(
        f =>
          `- \`${f.path}\`: ${f.category} (${f.confidence.toFixed(2)}, ${f.source})`
      ),
    ]);
    for (const f of r.findings) {
      console.log(
        `::error file=${f.path}::privacy-audit ${f.category} confidence ${f.confidence.toFixed(2)} (content withheld)`
      );
    }
    return r.findings.length ? 1 : 0;
  }
  console.error(
    'usage: privacy-audit.mjs --deterministic | --eval [--model] | --sweep [--out file]'
  );
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(
    code => process.exit(code),
    err => {
      console.error(`::error::privacy-audit crashed: ${err.message}`);
      process.exit(2);
    }
  );
}
