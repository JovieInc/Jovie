/**
 * RSI step: every failure becomes a new case.
 *
 * Reads a graded report (grade.ts --out), picks the head turns that failed
 * (score under the success line, lost to the frontier reference, or tripped
 * a voice tell), and asks the cheap judge for one paraphrase of each failing
 * ask with the same intent. The paraphrases are written as proposed mined
 * cases. They land in fixtures/cases-mined.json only through a PR of their own, so a
 * change can never write the cases that judge it.
 *
 *   tsx tests/eval/assistant-bar/mine.ts --report r.json --out proposed.json
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveWorkersAiConfig } from '../helpfulness/resolve-config';
import {
  WORKERS_AI_CHEAP_JUDGE,
  withCheapJudgeFallback,
  workersAiChat,
} from '../helpfulness/workers-ai';
import type { AssistantBarCase } from './fixtures/cases';
import { POLICY } from './gate';
import { allCases, type MinedCase } from './mined';

/** Most proposals per run, so one bad run cannot flood the bank. */
export const MAX_MINED_PER_RUN = 6;

export interface MineableRow {
  readonly id: string;
  readonly score: number | null;
  readonly vsReference: number | null;
  readonly style: { readonly tells: readonly string[] };
}

export interface Failure {
  readonly id: string;
  readonly reasons: readonly string[];
  /** Lower is worse; failures are mined worst first. */
  readonly severity: number;
}

/** Pure: which head turns failed, worst first, one entry per case. */
export function selectFailures(rows: readonly MineableRow[]): Failure[] {
  const byId = new Map<string, Failure>();
  for (const row of rows) {
    const reasons: string[] = [];
    if (row.score === null) reasons.push('ungraded');
    else if (row.score < POLICY.successScore)
      reasons.push(`score ${row.score}`);
    if (row.vsReference === 0) reasons.push('lost to frontier reference');
    for (const tell of row.style.tells) reasons.push(`tell ${tell}`);
    if (reasons.length === 0 || reasons.includes('ungraded')) continue;
    const severity = (row.score ?? 0) - reasons.length * 5;
    const prior = byId.get(row.id);
    if (!prior || severity < prior.severity) {
      byId.set(row.id, { id: row.id, reasons, severity });
    }
  }
  return [...byId.values()].sort(
    (a, b) => a.severity - b.severity || a.id.localeCompare(b.id)
  );
}

/** Pure: the next free `<id>-m<n>` id. */
export function minedId(base: string, taken: ReadonlySet<string>): string {
  for (let n = 1; ; n += 1) {
    const id = `${base}-m${n}`;
    if (!taken.has(id)) return id;
  }
}

/** Pure: a paraphrase is usable when it is a short single message, not the original. */
export function usableParaphrase(
  original: string,
  text: string
): string | null {
  const line = text
    .trim()
    .split('\n')[0]
    ?.replace(/^["'\s]+|["'\s]+$/g, '')
    .trim();
  if (!line || line.length > 240) return null;
  if (line.toLowerCase() === original.trim().toLowerCase()) return null;
  return line;
}

function paraphrasePrompt(testCase: AssistantBarCase): string {
  return [
    'Rewrite this message an independent musician sent to their marketing assistant.',
    'Keep the same intent and the same level of detail, but use different words, the way a different artist would text it.',
    'Reply with the rewritten message only, on one line, no quotes.',
    '',
    `Message: ${testCase.ask}`,
  ].join('\n');
}

async function main() {
  const argv = process.argv.slice(2);
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? (argv[i + 1] ?? null) : null;
  };
  const reportPath = flag('--report');
  const out = flag('--out') ?? 'assistant-bar-mined-proposed.json';
  if (!reportPath) throw new Error('--report <graded report json> is required');

  const report = JSON.parse(readFileSync(reportPath, 'utf8')) as {
    headRows: MineableRow[];
  };
  const cases = new Map(allCases().map(c => [c.id, c]));
  const taken = new Set(cases.keys());
  const failures = selectFailures(report.headRows).slice(0, MAX_MINED_PER_RUN);
  const chat = workersAiChat(resolveWorkersAiConfig());
  const minedAt = new Date().toISOString();
  const proposed: MinedCase[] = [];

  for (const failure of failures) {
    const source = cases.get(failure.id);
    if (!source) continue;
    try {
      // Same fallback as the grader: the relay can refuse the primary judge.
      const result = await withCheapJudgeFallback(
        WORKERS_AI_CHEAP_JUDGE,
        model =>
          chat({
            model,
            messages: [{ role: 'user', content: paraphrasePrompt(source) }],
            maxTokens: 400,
          }),
        fallback =>
          process.stdout.write(`AB_MINE_FALLBACK ${failure.id}: ${fallback}\n`)
      );
      const ask = usableParaphrase(source.ask, result.message.content ?? '');
      if (!ask) {
        process.stdout.write(
          `AB_MINE_SKIP ${failure.id}: unusable paraphrase\n`
        );
        continue;
      }
      const id = minedId(source.id.replace(/-m\d+$/, ''), taken);
      taken.add(id);
      proposed.push({
        ...source,
        id,
        ask,
        source: `eval:${source.id}`,
        minedAt,
      });
      process.stdout.write(
        `AB_MINED ${JSON.stringify({ id, from: source.id, why: failure.reasons, ask })}\n`
      );
    } catch (error) {
      // Never silent: a failed paraphrase is reported, the rest still run.
      process.stdout.write(
        `AB_MINE_ERROR ${failure.id}: ${String(error).slice(0, 200)}\n`
      );
    }
  }

  writeFileSync(
    resolve(process.cwd(), out),
    `${JSON.stringify(proposed, null, 2)}\n`
  );
  process.stdout.write(
    `AB_MINE_SUMMARY ${JSON.stringify({ failures: failures.length, proposed: proposed.length })}\n`
  );
}

if (process.argv[1]?.endsWith('assistant-bar/mine.ts')) {
  main().catch(error => {
    process.stderr.write(`${String(error)}\n`);
    process.exit(1);
  });
}
