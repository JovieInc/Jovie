/**
 * Offline DSP replay: run the seed corpus and print the scorecard.
 *
 *   pnpm --filter @jovie/web eval:replay:fast
 *   pnpm --filter @jovie/web eval:corpus:check
 *
 * Zero network by construction: `installDspReplay` answers every request from
 * a cassette and the network guard removes the escape routes. The scorecard is
 * deterministic — two runs with the same corpus and seed hash identically.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  checkCorpus,
  loadCorpus,
  splitCorpus,
} from '@/tests/dsp-replay/corpus';
import { runCorpus } from '@/tests/dsp-replay/runner';
import type { Scorecard } from '@/tests/dsp-replay/scorecard';

export interface ReplayCliOptions {
  readonly corpusDir: string;
  readonly outDir: string;
  readonly seed?: string;
  readonly checkOnly: boolean;
  readonly json: boolean;
  readonly gate: boolean;
  readonly simulateLatency: boolean;
  readonly coldStartP95Ms?: number;
  readonly volume?: number;
  readonly baselinePath?: string;
  readonly limit?: number;
  readonly stratum?: string;
}

export function parseReplayArgs(
  argv: readonly string[],
  webRoot: string = resolve(import.meta.dirname, '..')
): ReplayCliOptions {
  let corpusDir = join(webRoot, 'tests/dsp-replay/__fixtures__/corpus');
  let outDir = join(webRoot, '.eval/replay');
  let seed: string | undefined;
  let checkOnly = false;
  let json = false;
  let gate = false;
  let simulateLatency = true;
  let coldStartP95Ms: number | undefined;
  let volume: number | undefined;
  let baselinePath: string | undefined;
  let limit: number | undefined;
  let stratum: string | undefined;

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const next = (): string => {
      const value = argv[index + 1];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      index += 1;
      return value;
    };
    switch (arg) {
      case '--corpus':
        corpusDir = resolve(next());
        break;
      case '--out':
        outDir = resolve(next());
        break;
      case '--seed':
        seed = next();
        break;
      case '--baseline':
        baselinePath = resolve(next());
        break;
      case '--stratum':
        stratum = next();
        break;
      case '--limit':
        limit = Number(next());
        break;
      case '--cold-start-p95':
        coldStartP95Ms = Number(next());
        break;
      case '--volume':
        volume = Number(next());
        break;
      case '--check-only':
        checkOnly = true;
        break;
      case '--json':
        json = true;
        break;
      case '--gate':
        gate = true;
        break;
      case '--no-latency':
        simulateLatency = false;
        break;
      default:
        throw new Error(`Unknown option ${arg}`);
    }
  }
  return {
    corpusDir,
    outDir,
    ...(seed === undefined ? {} : { seed }),
    checkOnly,
    json,
    gate,
    simulateLatency,
    ...(coldStartP95Ms === undefined ? {} : { coldStartP95Ms }),
    ...(volume === undefined ? {} : { volume }),
    ...(baselinePath === undefined ? {} : { baselinePath }),
    ...(limit === undefined ? {} : { limit }),
    ...(stratum === undefined ? {} : { stratum }),
  };
}

/** Run one replay or corpus check; resolves with the process exit code. */
export async function runReplayCli(
  argv: readonly string[],
  webRoot?: string
): Promise<number> {
  const options = parseReplayArgs(argv, webRoot);
  const loaded = await loadCorpus(options.corpusDir);
  const check = checkCorpus(loaded);
  const filtered = loaded.cases.filter(
    loadedCase =>
      (options.stratum === undefined ||
        loadedCase.stratum === options.stratum) &&
      (options.limit === undefined ||
        loaded.cases.indexOf(loadedCase) < options.limit)
  );
  const corpus = { ...loaded, cases: filtered };

  if (options.checkOnly) {
    const summary = {
      ok: check.ok,
      stats: check.stats,
      problems: check.problems,
      split: {
        train: splitCorpus(corpus.cases, { seed: loaded.manifest.seed }).train
          .length,
        holdout: splitCorpus(corpus.cases, { seed: loaded.manifest.seed })
          .holdout.length,
      },
    };
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    return check.ok ? 0 : 1;
  }

  if (!check.ok) {
    process.stderr.write(
      `Corpus check failed:\n${check.problems.map(p => `  - ${p}`).join('\n')}\n`
    );
    return 1;
  }

  const baseline = options.baselinePath
    ? (JSON.parse(readFileSync(options.baselinePath, 'utf8')) as Scorecard)
    : undefined;

  const run = await runCorpus({
    corpus,
    ...(options.seed === undefined ? {} : { seed: options.seed }),
    simulateLatency: options.simulateLatency,
    ...(options.coldStartP95Ms === undefined
      ? {}
      : { cliColdStartP95Ms: options.coldStartP95Ms }),
    ...(options.volume === undefined
      ? {}
      : { targetMonthlyVolume: options.volume }),
    ...(baseline ? { baseline } : {}),
  });

  mkdirSync(options.outDir, { recursive: true });
  writeFileSync(
    join(options.outDir, 'manifest.json'),
    `${JSON.stringify(run.manifest, null, 2)}\n`
  );
  writeFileSync(
    join(options.outDir, 'scorecard.json'),
    `${JSON.stringify(run.scorecard, null, 2)}\n`
  );
  writeFileSync(join(options.outDir, 'scorecard.md'), run.markdown);

  const summary = {
    manifest: run.manifest,
    composite: run.scorecard.composite,
    guardrailsTripped: run.scorecard.guardrailsTripped,
    misses: run.misses.length,
    blockedNetworkCalls: run.blockedNetworkCalls,
    cases: run.observations.length,
    metrics: Object.fromEntries(
      Object.entries(run.scorecard.metrics).map(([id, value]) => [
        id,
        value.value,
      ])
    ),
  };
  if (options.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    process.stdout.write(`${run.markdown}\n`);
    process.stdout.write(
      `\nreport: ${join(options.outDir, 'scorecard.md')}\nmisses: ${run.misses.length} · blocked network calls: ${run.blockedNetworkCalls}\n`
    );
  }

  if (run.misses.length > 0) {
    process.stderr.write(
      `Replay misses (a case is incomplete):\n${run.misses
        .map(miss => `  - ${miss.method} ${miss.url}`)
        .join('\n')}\n`
    );
    return 1;
  }
  if (options.gate && run.scorecard.guardrailsTripped.length > 0) {
    process.stderr.write(
      `Guardrails tripped: ${run.scorecard.guardrailsTripped.join(', ')}\n`
    );
    return 1;
  }
  return 0;
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runReplayCli(process.argv.slice(2)).then(
    code => {
      process.exitCode = code;
    },
    (error: unknown) => {
      process.stderr.write(
        `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`
      );
      process.exitCode = 1;
    }
  );
}
