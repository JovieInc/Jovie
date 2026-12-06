import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import {
  planChangedLineCoverage,
  runChangedLineCoverageCheck,
} from './changed-test-coverage.mjs';

export const COVERAGE_SHARD_SCHEMA = 'jovie.source-coverage-shard/v1';
const SHARD_COUNT = 2;

/** @param {unknown} value @returns {value is Record<string, any>} */
const isRecord = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function isWebPath(path) {
  return (
    typeof path === 'string' &&
    path.startsWith('apps/web/') &&
    !path.endsWith('/') &&
    !path.includes('\\') &&
    !path.includes('\0') &&
    posix.normalize(path) === path
  );
}

function selectionKeys(specs) {
  if (!Array.isArray(specs))
    throw new Error('Missing coverage test selection.');
  const keys = new Set();
  for (const spec of specs) {
    if (
      !isRecord(spec) ||
      !isWebPath(spec.path) ||
      !/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(spec.path) ||
      typeof spec.project !== 'string'
    ) {
      throw new Error('Invalid coverage test specification.');
    }
    const key = JSON.stringify([spec.project, spec.path]);
    if (keys.has(key))
      throw new Error('Duplicate coverage test specification.');
    keys.add(key);
  }
  return keys;
}

function assertStatementMap(coverage) {
  if (!isRecord(coverage)) throw new Error('Invalid shard coverage map.');
  for (const [path, file] of Object.entries(coverage)) {
    if (
      !isWebPath(path) ||
      file?.path !== path ||
      !isRecord(file.statementMap) ||
      !isRecord(file.s) ||
      Object.keys(file.statementMap).length !== Object.keys(file.s).length
    ) {
      throw new Error(`Invalid shard coverage file: ${path}.`);
    }
    for (const [id, location] of Object.entries(file.statementMap)) {
      const { start, end } = location ?? {};
      if (
        !Number.isSafeInteger(start?.line) ||
        start.line < 1 ||
        !Number.isSafeInteger(end?.line) ||
        end.line < start.line ||
        !Number.isSafeInteger(start.column) ||
        start.column < 0 ||
        !Number.isSafeInteger(end.column) ||
        end.column < 0 ||
        (start.line === end.line && end.column < start.column) ||
        !Object.hasOwn(file.s, id) ||
        !Number.isSafeInteger(file.s[id]) ||
        file.s[id] < 0
      ) {
        throw new Error(`Invalid shard statement ${id} in ${path}.`);
      }
    }
  }
}

/**
 * Validate both reports before giving their statement maps to the existing
 * ratchet. Each producer records Vitest's project/file selection before
 * partitioning and the specifications completed by its own run afterwards.
 * Coverage keys and file paths are repository-relative on every runner.
 *
 * @param {unknown[]} reports
 * @param {{base: string, head: string, policy: string, relatedTests: string[]}} expected
 */
function readCompleteCoverageShards(reports, expected) {
  if (reports.length !== SHARD_COUNT) {
    throw new Error(
      `Exactly ${SHARD_COUNT} source coverage shards are required.`
    );
  }
  const shards = new Set();
  const completed = new Set();
  let selected = new Set();
  const maps = [];
  for (const report of reports) {
    if (
      !isRecord(report) ||
      report.schema !== COVERAGE_SHARD_SCHEMA ||
      report.base !== expected.base ||
      report.head !== expected.head ||
      report.policy !== expected.policy ||
      report.count !== SHARD_COUNT ||
      !Number.isInteger(report.index) ||
      report.index < 1 ||
      report.index > SHARD_COUNT ||
      shards.has(report.index)
    ) {
      throw new Error('Invalid, foreign or duplicate source coverage shard.');
    }
    shards.add(report.index);
    const current = selectionKeys(report.selected);
    if (shards.size === 1) selected = current;
    if (
      current.size !== selected.size ||
      [...current].some(key => !selected.has(key))
    ) {
      throw new Error(
        'Coverage shards disagree on the complete test selection.'
      );
    }
    for (const key of selectionKeys(report.completed)) {
      if (!selected.has(key) || completed.has(key)) {
        throw new Error('Foreign or duplicate completed coverage test.');
      }
      completed.add(key);
    }

    assertStatementMap(report.coverage);
    maps.push(report.coverage);
  }
  const selectedPaths = new Set([...selected].map(key => JSON.parse(key)[1]));
  if (
    selected.size === 0 ||
    completed.size !== selected.size ||
    expected.relatedTests.some(path => !selectedPaths.has(`apps/web/${path}`))
  ) {
    throw new Error('Incomplete coverage test selection.');
  }
  return maps;
}

/** @param {{base: string, head: string, shardReportPaths: string[], repoRoot?: string}} options */
export function runSourceCoverageShardCheck({
  base,
  head,
  shardReportPaths,
  repoRoot = resolve(import.meta.dirname, '../..'),
}) {
  const plan = planChangedLineCoverage({ base, head, repoRoot });
  if (!plan.applicable) {
    throw new Error(
      'Shard reports require an applicable source coverage plan.'
    );
  }
  const policy = execFileSync(
    'git',
    ['rev-parse', `${head}:scripts/lib/changed-test-coverage.mjs`],
    { cwd: repoRoot, encoding: 'utf8' }
  ).trim();
  const reports = shardReportPaths.map(path =>
    JSON.parse(readFileSync(path, 'utf8'))
  );
  const coverageMaps = readCompleteCoverageShards(reports, {
    base,
    head,
    policy,
    relatedTests: plan.relatedTests,
  });
  return runChangedLineCoverageCheck({ base, head, repoRoot, coverageMaps });
}
