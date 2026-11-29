/**
 * Assistant-bar grader: scores the base and head arms (./generate.ts) and the
 * frontier reference replies with one cross-family judge, runs the promotion
 * gate, and prints a receipt plus side-by-side transcripts.
 *
 * CI runs the BASE branch's copy of this file and its cases, so a PR cannot
 * loosen the grader that scores it.
 *
 *   WORKERS_AI_TOKEN=... pnpm exec tsx tests/eval/assistant-bar/grade.ts \
 *     --base /tmp/base.json --head /tmp/head.json --mode improve --out /tmp/receipt.json
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFixture } from '../helpfulness/fixtures';
import {
  assertNoGatewaySpend,
  resolveWorkersAiConfig,
} from '../helpfulness/resolve-config';
import {
  WORKERS_AI_CHEAP_JUDGE,
  WORKERS_AI_STRONG_JUDGE,
  withCheapJudgeFallback,
  workersAiChat,
} from '../helpfulness/workers-ai';
import type { AssistantBarCase } from './fixtures/cases';
import { decide, type GateArm, type GateMode } from './gate';
import type { ArmReport, ArmRow } from './generate';
import { allCases } from './mined';
import {
  ASSISTANT_BAR_VERSION,
  buildPairwisePrompt,
  buildRubricPrompt,
  caseScore,
  checkStyle,
  type JudgeInput,
  parsePairwise,
  parseRubric,
  type RubricVerdict,
  type StyleCheck,
} from './spec';

const HERE = dirname(fileURLToPath(import.meta.url));

interface Reference {
  readonly text: string;
  readonly toolCalls: readonly { name: string; input: unknown }[];
}

interface GradedRow {
  readonly id: string;
  readonly sample: number;
  readonly text: string;
  readonly toolCalls: ArmRow['toolCalls'];
  readonly style: StyleCheck;
  readonly rubric: RubricVerdict | null;
  readonly score: number | null;
  /** vs the frontier reference: 1 win, 0.5 tie, 0 loss, null no reference. */
  readonly vsReference: number | null;
  readonly tokens: number;
}

function flag(argv: string[], name: string): string | null {
  const i = argv.indexOf(name);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
}

/** Stable 0/1 from a string, so A/B order is random per row but reproducible. */
function coin(key: string): boolean {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2 === 0;
}

type Chat = ReturnType<typeof workersAiChat>;

/** Judges that actually answered, so the summary never names one that didn't. */
const judgesUsed = new Set<string>();

async function ask(chat: Chat, model: string, prompt: string): Promise<string> {
  const result = await withCheapJudgeFallback(model, m => {
    const call = chat({
      model: m,
      messages: [{ role: 'user', content: prompt }],
      maxTokens: 16_000,
    });
    return call.then(r => {
      judgesUsed.add(m);
      return r;
    });
  });
  return result.message.content ?? '';
}

async function rubric(chat: Chat, model: string, input: JudgeInput) {
  const prompt = buildRubricPrompt(input);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const verdict = parseRubric(await ask(chat, model, prompt));
      if (verdict) return verdict;
    } catch (error) {
      process.stderr.write(
        `rubric judge error: ${String(error).slice(0, 200)}\n`
      );
    }
  }
  return null;
}

async function pairwise(
  chat: Chat,
  model: string,
  context: Omit<JudgeInput, 'reply'>,
  reply: Reference,
  reference: Reference,
  key: string
): Promise<number | null> {
  const replyFirst = coin(key);
  const prompt = replyFirst
    ? buildPairwisePrompt(context, reply, reference)
    : buildPairwisePrompt(context, reference, reply);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const winner = parsePairwise(await ask(chat, model, prompt));
      if (winner === 'tie') return 0.5;
      if (winner) return (winner === 'A') === replyFirst ? 1 : 0;
    } catch (error) {
      process.stderr.write(
        `pairwise judge error: ${String(error).slice(0, 200)}\n`
      );
    }
  }
  return null;
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
) {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next;
        next += 1;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

/**
 * What the subject could truthfully say: the fixture's facts plus what its
 * insights tool returns. Without the tool's evidence the judge marks real
 * numbers (Instagram's share of visits) as invented.
 */
export function factsFor(c: AssistantBarCase, now: Date): readonly string[] {
  const fixture = buildFixture(c.fixture, now);
  const raw = (fixture.insights as { insights?: unknown } | null)?.insights;
  const insights = Array.isArray(raw) ? raw : [];
  return [
    ...fixture.facts,
    ...insights.flatMap(i => {
      const { title, evidence } = (i ?? {}) as {
        title?: unknown;
        evidence?: unknown;
      };
      return typeof title === 'string'
        ? [
            `Insights tool result: ${title}. ${typeof evidence === 'string' ? evidence : ''}`.trim(),
          ]
        : [];
    }),
  ];
}

function contextFor(c: AssistantBarCase, now: Date): Omit<JudgeInput, 'reply'> {
  return {
    facts: factsFor(c, now),
    history: c.history ?? [],
    ask: c.ask,
    great: c.great,
  };
}

async function gradeArm(
  chat: Chat,
  model: string,
  arm: ArmReport,
  cases: Map<string, AssistantBarCase>,
  references: Record<string, Reference>,
  now: Date
): Promise<GradedRow[]> {
  return mapLimit(arm.rows, 3, async row => {
    const c = cases.get(row.id);
    const style = checkStyle(row.text);
    if (!c || row.error) {
      return { ...row, style, rubric: null, score: null, vsReference: null };
    }
    const context = contextFor(c, now);
    const reply = { text: row.text, toolCalls: row.toolCalls };
    const verdict = await rubric(chat, model, { ...context, reply });
    const reference = references[row.id];
    const vsReference = reference
      ? await pairwise(
          chat,
          model,
          context,
          reply,
          reference,
          `${arm.arm}:${row.id}:${row.sample}`
        )
      : null;
    process.stdout.write(`graded ${arm.arm} ${row.id}#${row.sample}\n`);
    return {
      id: row.id,
      sample: row.sample,
      text: row.text,
      toolCalls: row.toolCalls,
      style,
      rubric: verdict,
      score: verdict ? caseScore(verdict, style) : null,
      vsReference,
      tokens: row.tokens,
    };
  });
}

function toGateArm(
  sha: string,
  rows: GradedRow[],
  cases: Map<string, AssistantBarCase>
): GateArm {
  const byId = new Map<string, GradedRow[]>();
  for (const r of rows) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
  return {
    sha,
    rows: [...byId].map(([id, rs]) => ({
      id,
      category: cases.get(id)?.category ?? 'unknown',
      safety: cases.get(id)?.safety ?? false,
      scores: rs.map(r => r.score),
      tokens: rs.reduce((n, r) => n + r.tokens, 0),
    })),
  };
}

function avg(values: readonly (number | null)[]): number | null {
  const ok = values.filter((v): v is number => v !== null);
  return ok.length === 0 ? null : ok.reduce((s, v) => s + v, 0) / ok.length;
}

function oneLine(text: string, max = 280): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const basePath = flag(argv, '--base');
  const headPath = flag(argv, '--head');
  const out = flag(argv, '--out');
  const mode = (flag(argv, '--mode') ?? 'improve') as GateMode;
  // gpt-oss (OpenAI family) judges GLM replies: cross-family, and on the relay
  // allowlist. The strong judge (DeepSeek V4 Pro) was refused by the relay on
  // the first run (2026-11-29, run 46229721249).
  const judgeFlag = flag(argv, '--judge') ?? 'cheap';
  const model =
    judgeFlag === 'cheap'
      ? WORKERS_AI_CHEAP_JUDGE
      : judgeFlag === 'strong'
        ? WORKERS_AI_STRONG_JUDGE
        : judgeFlag;
  if (!basePath || !headPath || !out)
    throw new Error('--base, --head and --out are required');
  assertNoGatewaySpend(process.env, false);

  const chat = workersAiChat(resolveWorkersAiConfig());
  const base = JSON.parse(readFileSync(basePath, 'utf8')) as ArmReport;
  const head = JSON.parse(readFileSync(headPath, 'utf8')) as ArmReport;
  const cases = new Map(allCases().map(c => [c.id, c]));
  const references = JSON.parse(
    readFileSync(join(HERE, 'fixtures', 'references.json'), 'utf8')
  ) as Record<string, Reference>;
  const now = new Date(head.ranAt);

  const referenceRows = await mapLimit(
    [...cases.values()].filter(c => references[c.id]),
    3,
    async c => {
      const ref = references[c.id];
      const style = checkStyle(ref.text);
      const verdict = await rubric(chat, model, {
        ...contextFor(c, now),
        reply: ref,
      });
      return { id: c.id, score: verdict ? caseScore(verdict, style) : null };
    }
  );
  const baseRows = await gradeArm(chat, model, base, cases, references, now);
  const headRows = await gradeArm(chat, model, head, cases, references, now);

  const receipt = decide(
    toGateArm(base.sha, baseRows, cases),
    toGateArm(head.sha, headRows, cases),
    mode
  );
  const summary = {
    version: ASSISTANT_BAR_VERSION,
    judge: judgesUsed.size > 0 ? [...judgesUsed].join('+') : model,
    subject: head.model,
    referenceScore: Math.round(avg(referenceRows.map(r => r.score)) ?? 0),
    baseScore: receipt.baseScore,
    headScore: receipt.headScore,
    baseWinRateVsReference: Math.round(
      (avg(baseRows.map(r => r.vsReference)) ?? 0) * 100
    ),
    headWinRateVsReference: Math.round(
      (avg(headRows.map(r => r.vsReference)) ?? 0) * 100
    ),
    baseMedianWords: median(baseRows.map(r => r.style.words)),
    headMedianWords: median(headRows.map(r => r.style.words)),
    baseTells: baseRows.reduce((n, r) => n + r.style.tells.length, 0),
    headTells: headRows.reduce((n, r) => n + r.style.tells.length, 0),
  };
  const report = { summary, receipt, referenceRows, baseRows, headRows };
  const outPath = resolve(process.cwd(), out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);

  // A judge that never answered is a broken run, not a hold: fail loudly.
  const graded = [...referenceRows, ...baseRows, ...headRows].filter(
    r => r.score !== null
  ).length;
  if (graded === 0) {
    process.stdout.write(
      `::error::assistant-bar: judge ${model} graded nothing; see judge errors above\n`
    );
    process.exitCode = 2;
  }
  const blanks = (rows: readonly ArmRow[]) =>
    rows.filter(r => r.modelTextEmpty).map(r => r.id);
  process.stdout.write(
    `AB_BLANKS ${JSON.stringify({ base: blanks(base.rows), head: blanks(head.rows) })}\n`
  );

  // The log is the readable record: one line per case, then the receipt.
  const refScore = new Map(referenceRows.map(r => [r.id, r.score]));
  for (const c of cases.values()) {
    const b = baseRows.filter(r => r.id === c.id);
    const h = headRows.filter(r => r.id === c.id);
    process.stdout.write(
      `AB_CASE ${JSON.stringify({
        id: c.id,
        category: c.category,
        ask: c.ask,
        ref: {
          score: refScore.get(c.id) ?? null,
          text: oneLine(references[c.id]?.text ?? ''),
        },
        base: {
          score: avg(b.map(r => r.score)),
          vsRef: avg(b.map(r => r.vsReference)),
          tools: b[0]?.toolCalls.map(t => t.name),
          tells: b[0]?.style.tells,
          why: b[0]?.rubric?.why,
          text: oneLine(b[0]?.text ?? ''),
        },
        head: {
          score: avg(h.map(r => r.score)),
          vsRef: avg(h.map(r => r.vsReference)),
          tools: h[0]?.toolCalls.map(t => t.name),
          tells: h[0]?.style.tells,
          why: h[0]?.rubric?.why,
          text: oneLine(h[0]?.text ?? ''),
        },
      })}\n`
    );
  }
  process.stdout.write(`AB_SUMMARY ${JSON.stringify(summary)}\n`);
  process.stdout.write(`AB_RECEIPT ${JSON.stringify(receipt)}\n`);
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

if (process.argv[1]?.endsWith('assistant-bar/grade.ts')) {
  main().catch(error => {
    process.stderr.write(`${String(error)}\n`);
    process.exit(1);
  });
}
