/**
 * Assistant-bar arm: run every case through the chat prompt in this checkout
 * and write the replies. Grading happens in ./grade.ts with the trusted
 * (base-branch) grader, so the code under test never grades itself.
 *
 *   WORKERS_AI_TOKEN=... pnpm exec tsx --import ./tests/eval/promptfoo/server-only-preload.mjs \
 *     tests/eval/assistant-bar/generate.ts --arm head --samples 1 --out /tmp/head.json
 *
 * Cost: Workers AI startup credits, about 10k input tokens per case per sample.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  assertNoGatewaySpend,
  resolveWorkersAiConfig,
} from '../helpfulness/resolve-config';
import { askJovie } from '../helpfulness/run';
import {
  WORKERS_AI_SUBJECT_MODEL,
  workersAiChat,
} from '../helpfulness/workers-ai';
import { allCases } from './mined';

/** Cases x samples cap, so a loop can never fan out unbounded spend. */
export const MAX_TURNS_PER_ARM = 150;

/**
 * Production's chat reasoning effort (CHAT_REASONING_EFFORT in
 * lib/constants/ai-models.ts), pinned here so the base arm can run on trees
 * that predate that export. gate.ci.test.ts keeps the two equal.
 */
export const SUBJECT_REASONING_EFFORT = 'low' as const;

export interface ArmRow {
  readonly id: string;
  readonly sample: number;
  readonly text: string;
  readonly toolCalls: readonly { name: string; input: unknown }[];
  readonly tokens: number;
  readonly ms: number;
  readonly error?: string;
  /** The model ended with no visible text; `text` is the persisted fallback. */
  readonly modelTextEmpty?: true;
}

export interface ArmReport {
  readonly arm: string;
  readonly sha: string;
  readonly model: string;
  readonly ranAt: string;
  readonly rows: readonly ArmRow[];
}

function flag(argv: string[], name: string): string | null {
  const i = argv.indexOf(name);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const arm = flag(argv, '--arm') ?? 'head';
  const out = flag(argv, '--out');
  const samples = Math.max(
    1,
    Math.min(3, Number(flag(argv, '--samples')) || 1)
  );
  if (!out) throw new Error('--out is required');
  assertNoGatewaySpend(process.env, false);
  const chat = workersAiChat(resolveWorkersAiConfig());
  const cases = allCases();
  if (cases.length * samples > MAX_TURNS_PER_ARM) {
    throw new Error(
      `${cases.length * samples} turns exceeds ${MAX_TURNS_PER_ARM}`
    );
  }
  const now = new Date();
  const jobs = cases.flatMap(c =>
    Array.from({ length: samples }, (_, sample) => ({ c, sample }))
  );
  const rows: ArmRow[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      while (next < jobs.length) {
        const { c, sample } = jobs[next];
        next += 1;
        try {
          const { reply, usage, ms, modelTextEmpty } = await askJovie(
            chat,
            c,
            now,
            WORKERS_AI_SUBJECT_MODEL,
            { reasoningEffort: SUBJECT_REASONING_EFFORT }
          );
          rows.push({
            id: c.id,
            sample,
            text: reply.text,
            toolCalls: reply.toolCalls.map(t => ({
              name: t.name,
              input: t.input,
            })),
            tokens: usage.input + usage.output,
            ms,
            ...(modelTextEmpty ? { modelTextEmpty: true } : {}),
          });
        } catch (error) {
          // A failed turn is a recorded row, never a silent gap: the gate holds on it.
          rows.push({
            id: c.id,
            sample,
            text: '',
            toolCalls: [],
            tokens: 0,
            ms: 0,
            error: String(error).slice(0, 300),
          });
        }
        process.stdout.write(`${arm} ${c.id}#${sample} done\n`);
      }
    })
  );
  let sha = 'unknown';
  try {
    sha = execFileSync('git', ['rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
  } catch {
    // not a git checkout; keep 'unknown'
  }
  const report: ArmReport = {
    arm,
    sha,
    model: WORKERS_AI_SUBJECT_MODEL,
    ranAt: now.toISOString(),
    rows,
  };
  const outPath = resolve(process.cwd(), out);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
}

if (process.argv[1]?.endsWith('assistant-bar/generate.ts')) {
  main().catch(error => {
    process.stderr.write(`${String(error)}\n`);
    process.exit(1);
  });
}
