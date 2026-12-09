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
  loadRatchetConfig,
  metricsFromLanes,
  metricsFromMeasurement,
} from './lib/ci-typecheck-telemetry.mjs';
import { commandResult } from './lib/typecheck-command.mjs';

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
    skipMeasure: argv.includes('--skip-measure'),
  };
}

async function measureWebTypecheckPeak() {
  return commandResult(
    [
      'corepack',
      'pnpm',
      '--filter=@jovie/web',
      'exec',
      'tsc',
      '-p',
      'tsconfig.typecheck.json',
      '--noEmit',
      '--incremental',
      '--tsBuildInfoFile',
      '.cache/tsbuildinfo-ci-telemetry',
      '--extendedDiagnostics',
      '--pretty',
      'false',
    ],
    {},
    15 * 60 * 1000
  );
}

/** @param {string | undefined} lanesPath */
function readLanes(lanesPath) {
  if (!lanesPath || !existsSync(lanesPath)) return null;
  try {
    return JSON.parse(readFileSync(lanesPath, 'utf8'));
  } catch {
    return null;
  }
}

function typecheckLaneWallMs(lanesDoc) {
  const lane = lanesDoc?.lanes?.find(item => item.id === 'typecheck');
  if (!lane || lane.status === 'skipped') return null;
  return Number.isFinite(lane.durationMs) ? lane.durationMs : null;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const lanesDoc = options.lanes ? readLanes(options.lanes) : null;
  const runnerKills = lanesDoc ? detectRunnerKillsInLanes(lanesDoc) : [];

  const reused = lanesDoc?.reused === true;
  const typecheckRan = typecheckLaneWallMs(lanesDoc) !== null;

  let metrics = lanesDoc
    ? metricsFromLanes(lanesDoc)
    : {
        wallTimeMs: null,
        peakRssKb: null,
        instantiations: null,
        checkMs: null,
        diagnostics: null,
      };

  const shouldMeasurePeak =
    !options.skipMeasure &&
    process.env.CI === 'true' &&
    !reused &&
    typecheckRan &&
    (metrics.peakRssKb == null ||
      metrics.instantiations == null ||
      metrics.checkMs == null) &&
    existsSync('/usr/bin/time');

  let measured = null;
  if (shouldMeasurePeak) {
    measured = await measureWebTypecheckPeak();
    const fromMeasure = metricsFromMeasurement(measured, {
      wallTimeMs: metrics.wallTimeMs,
    });
    metrics = {
      wallTimeMs: metrics.wallTimeMs ?? fromMeasure.wallTimeMs,
      peakRssKb: fromMeasure.peakRssKb ?? metrics.peakRssKb,
      instantiations: metrics.instantiations ?? fromMeasure.instantiations,
      checkMs: metrics.checkMs ?? fromMeasure.checkMs,
      diagnostics: metrics.diagnostics ?? fromMeasure.diagnostics,
    };
    if (measured.exitCode !== 0) {
      console.error(
        `[ci-typecheck-telemetry] peak measure failed (exit ${measured.exitCode}); telemetry still recorded`
      );
    }
  }

  const ratchetConfig = loadRatchetConfig();
  const ratchet = evaluateCiTypecheckRatchet(metrics, ratchetConfig);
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
    measurement: measured
      ? {
          exitCode: measured.exitCode,
          timedOut: measured.timedOut,
          peakCapture: true,
        }
      : null,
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

  if (options.enforce && typecheckRan && !reused && ratchet.status === 'fail') {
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
