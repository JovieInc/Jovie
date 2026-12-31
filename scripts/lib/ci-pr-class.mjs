#!/usr/bin/env node
// Automated CI / heartbeat / cost-ratchet PR class (JOV-18537).
// One path list for Cap A (open-pr-cap) and Cap B (pr_wip.py). Labels alone
// never classify. Product files, mixed product+CI, missing files, or a
// truncated file list fail closed: the PR still counts.
//
//   node scripts/lib/ci-pr-class.mjs --batch   stdin JSON array of subjects
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { MARKETING_PATH_PREFIXES } from './marketing-fast-track.mjs';
import { classifyPrLane, LANES, laneOfPath } from './pr-lanes.mjs';

export const CI_TITLE = /^(?:ci:|ci\(|fix\(ci\)|feat\(ci\)|chore\(ci\))/i;

export const PRODUCT_PATH_PREFIXES = Object.freeze([
  'apps/web/',
  'apps/docs/',
  'apps/console/',
  'apps/extension/',
  'apps/ios/',
  'apps/macos/',
  'apps/macos-swift/',
  'apps/desktop/',
  'apps/ovie/',
  'packages/apple/',
  'fastlane/',
  ...MARKETING_PATH_PREFIXES,
]);

/** Heartbeat SLA and ratchet registry paths from the open-PR cap design. */
export const HEARTBEAT_PATHS = Object.freeze([
  '.github/factory/',
  'scripts/factory-ratchet-registry-check.mjs',
  'scripts/lib/factory-ratchet-',
  'scripts/lib/factory-heartbeat-sla.mjs',
  'scripts/lib/json-heartbeat-receipt.mjs',
  'docs/metrics/factory-',
]);

export const COST_PATHS = Object.freeze([
  'scripts/lib/factory-cost-ratchets.mjs',
  '.github/factory/ratchet-candidates.json',
  'docs/metrics/factory-cost-metrics.json',
  'docs/metrics/factory-harness-lock-in.json',
]);

export const COMPOUNDING_ISSUES = Object.freeze([
  'JOV-17524',
  'JOV-17682',
  'JOV-17679',
  'JOV-17653',
  'JOV-17306',
  'TIM-181',
  'JOV-8258',
  'JOV-17405',
]);

const CI_FLEET_DOCS = new Set([LANES.CI, LANES.FLEET, 'neutral']);

export function pathsOf(files) {
  return (files ?? []).flatMap(file =>
    typeof file === 'string'
      ? [file]
      : [file?.filename ?? file?.path, file?.previous_filename].filter(Boolean)
  );
}

function matchesPrefix(path, prefixes) {
  return prefixes.some(prefix => path === prefix || path.startsWith(prefix));
}

function productPath(path) {
  return matchesPrefix(path, PRODUCT_PATH_PREFIXES);
}

function factoryPath(path) {
  return (
    matchesPrefix(path, HEARTBEAT_PATHS) || matchesPrefix(path, COST_PATHS)
  );
}

function filesComplete(paths, changedFiles) {
  if (paths.length === 0) return false;
  if (Number.isFinite(changedFiles) && changedFiles > paths.length)
    return false;
  return true;
}

function ciFleetDocsOnly(paths) {
  return paths.every(path => CI_FLEET_DOCS.has(laneOfPath(path)));
}

function compoundingClass({ title = '', branch = '' } = {}) {
  if (String(branch).startsWith('compounding/')) return true;
  const text = `${title}\n${branch}`;
  return COMPOUNDING_ISSUES.some(id =>
    new RegExp(`\\b${id}\\b`, 'i').test(text)
  );
}

/**
 * True when repo evidence says this is an automated CI, heartbeat, or
 * cost-ratchet PR and it does not also change a product path.
 * @param {{ title?: string, branch?: string, files?: unknown[], changedFiles?: number }} pr
 */
export function automatedCiPr(pr = {}) {
  const paths = pathsOf(pr.files);
  if (!filesComplete(paths, pr.changedFiles)) return false;
  if (paths.some(productPath)) return false;
  if (
    classifyPrLane(paths, { changedFiles: pr.changedFiles }).lane === LANES.CI
  )
    return true;
  if (paths.some(factoryPath) && ciFleetDocsOnly(paths)) return true;
  if (CI_TITLE.test(pr.title ?? '') && ciFleetDocsOnly(paths)) return true;
  if (compoundingClass(pr) && ciFleetDocsOnly(paths)) return true;
  return false;
}

function batch(stdin) {
  const rows = JSON.parse(stdin);
  if (!Array.isArray(rows))
    throw new Error('ci-pr-class: expected a JSON array');
  return rows.map(row => automatedCiPr(row));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.argv[2] !== '--batch') {
    console.error('usage: ci-pr-class.mjs --batch');
    process.exitCode = 2;
  } else {
    process.stdout.write(`${JSON.stringify(batch(readFileSync(0, 'utf8')))}\n`);
  }
}
