#!/usr/bin/env node
/**
 * How many workflows start only because another workflow finished
 * (`on: workflow_run`). Each is a link GitHub can drop without a trace.
 *
 * Exit 0 when the helpers nobody else owns are down to `HELPERS_LEFT`, the
 * total fell by as much, and no timer replaced a chain. Exit 1 otherwise.
 * The release and queue chains are other captains' work, and the app-store
 * ones need Apple's own steps, so they are counted but not the target.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DIR = new URL('../workflows/', import.meta.url);
/** Read on 2026-12-24: 37 chained, 14 of them helpers, 19 on a timer. */
export const LIMITS = { chained: 27, helpers: 4, timers: 19 };
/** Someone else's: releases, the merge queue and pull requests, Apple apps. */
const OWNED = new Set([
  'claim-checkout-dogfood.yml',
  'controller-quota-replay.yml',
  'delivery-control-receipts.yml',
  'postdeploy-probes.yml',
  'production-continuity-release.yml',
  'production-controller.yml',
  'staging-checkout-certification.yml',
  'staging-controller.yml',
  'staging-profile-mirror.yml',
  'auto-ready-agent-drafts.yml',
  'fleet-rules-ready-rerun.yml',
  'lane-fix-relay.yml',
  'main-red-eject.yml',
  'merge-queue-green-enroll.yml',
  'merge-queue-stall-guard.yml',
  'pr-conflict-handler.yml',
  'rolling-ci-dispatch.yml',
  'summer-pr-no-stall.yml',
  'unit-route-hosted-alert.yml',
  'artifact-freshness.yml',
  'desktop-dogfood.yml',
  'desktop-release.yml',
  'ios-testflight.yml',
]);

/** `name` as a trigger key, or inside `on: x` / `on: [x, y]`. */
export const startsOn = (yaml, name) =>
  new RegExp(
    `^\\s+["']?${name}["']?:|^["']?on["']?:.*\\b${name}\\b|^\\s+- ${name}\\s*$`,
    'mu'
  ).test(yaml);

/** @param {{ name: string, yaml: string }[]} workflows */
export function count(workflows) {
  const chained = workflows
    .filter(w => startsOn(w.yaml, 'workflow_run'))
    .map(w => w.name);
  return {
    chained: chained.length,
    helpers: chained.filter(name => !OWNED.has(name)),
    timers: workflows.filter(w => startsOn(w.yaml, 'schedule')).length,
  };
}

export const met = counts =>
  counts.chained <= LIMITS.chained &&
  counts.helpers.length <= LIMITS.helpers &&
  counts.timers <= LIMITS.timers;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const counts = count(
    readdirSync(DIR)
      .filter(name => /\.ya?ml$/u.test(name))
      .map(name => ({ name, yaml: readFileSync(new URL(name, DIR), 'utf8') }))
  );
  console.log(JSON.stringify({ ...counts, limits: LIMITS }));
  process.exitCode = met(counts) ? 0 : 1;
}
