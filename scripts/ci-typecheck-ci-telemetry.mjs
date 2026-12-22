#!/usr/bin/env node
/**
 * Record and enforce CI web typecheck telemetry on ci-fast (typecheck).
 *
 * Usage:
 *   node scripts/ci-typecheck-ci-telemetry.mjs record [--enforce] [--lanes path] [--output path] [--trend path]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';

import {
  annotateRunnerKillFailures,
  appendTrendEntry,
  CI_TYPECHECK_TELEMETRY_SCHEMA,
  detectRunnerKillsInLanes,
  evaluateCiTypecheckRatchet,
  LANE_METRIC_KEYS,
  loadRatchetConfig,
  metricsFromLanes,
} from './lib/ci-typecheck-telemetry.mjs';

const ROOT = resolve(import.meta.dirname, '..');

function argValue(argv, flag, fallback) {
  const index = argv.indexOf(flag);
  return index === -1 ? fallback : argv[index + 1];
}

function parseArgs(argv) {
  return {
    enforce: argv.includes('--enforce'),
    lanes: argValue(argv, '--lanes', process.env.CI_FAST_LANES_OUT ?? ''),
    output: resolve(
      ROOT,
      argValue(
        argv,
        '--output',
        process.env.CI_TYPECHECK_TELEMETRY_OUT ??
          '.context/ci-typecheck-telemetry/latest.json'
      )
    ),
    trend: resolve(
      ROOT,
      argValue(
        argv,
        '--trend',
        process.env.CI_TYPECHECK_TELEMETRY_TREND ??
          '.context/ci-typecheck-telemetry/trend.jsonl'
      )
    ),
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const lanesDoc =
    options.lanes && existsSync(options.lanes)
      ? JSON.parse(readFileSync(options.lanes, 'utf8'))
      : {};
  const reused = lanesDoc.reused === true;
  const lanes = lanesDoc.lanes ?? [];
  const runnerKills = detectRunnerKillsInLanes({ lanes });
  const metrics = metricsFromLanes({ lanes });
  const ratchet = evaluateCiTypecheckRatchet(metrics, loadRatchetConfig());
  const active = lanes.some(
    lane =>
      ['typecheck', 'web-tests-typecheck'].includes(lane.id) &&
      lane.status !== 'skipped'
  );
  if (!reused && !lanes.some(lane => lane.id === 'typecheck')) {
    ratchet.status = 'fail';
    ratchet.reason = 'missing typecheck lane receipt';
  } else if (active) {
    const missing = [
      ...LANE_METRIC_KEYS.filter(key => !Number.isFinite(metrics[key])),
      ...(metrics.packages == null ? ['packages'] : []),
    ];
    if (missing.length) {
      ratchet.status = 'fail';
      ratchet.reason = `missing metrics: ${missing.join(', ')}`;
    }
  }
  const record = {
    schema: CI_TYPECHECK_TELEMETRY_SCHEMA,
    generatedAt: new Date().toISOString(),
    execution: {
      runId: process.env.GITHUB_RUN_ID ?? null,
      runAttempt: process.env.GITHUB_RUN_ATTEMPT ?? null,
      sha: process.env.GITHUB_SHA ?? null,
      eventName: process.env.GITHUB_EVENT_NAME ?? null,
      job: process.env.GITHUB_JOB ?? null,
    },
    reused,
    metrics,
    ratchet,
    runnerKills,
  };

  mkdirSync(dirname(options.output), { recursive: true });
  writeFileSync(options.output, `${JSON.stringify(record, null, 2)}\n`);
  appendTrendEntry(options.trend, {
    at: record.generatedAt,
    sha: record.execution.sha,
    runId: record.execution.runId,
    metrics: record.metrics,
    ratchetStatus: record.ratchet.status,
  });

  console.log(`[ci-typecheck-telemetry] wrote ${options.output}`);
  console.log(JSON.stringify({ metrics, ratchet }, null, 2));

  if (runnerKills.length > 0) {
    annotateRunnerKillFailures(runnerKills);
    process.exitCode = 1;
    return;
  }

  if (options.enforce && ratchet.status === 'fail') {
    if (ratchet.reason)
      console.error(`::error title=Typecheck CI ratchet::${ratchet.reason}`);
    for (const breach of ratchet.breaches) {
      console.error(
        `::error title=Typecheck CI ratchet::${breach.key}=${breach.value} exceeds ceiling ${breach.ceiling}`
      );
    }
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
