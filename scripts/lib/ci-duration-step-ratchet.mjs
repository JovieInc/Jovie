/**
 * Per-step CI duration series for the nightly duration ratchet.
 * Install, Next build, runner cold start, and remaining structural wall.
 */

import { computeP95 } from './ci-duration-ratchet.mjs';

export const STEP_SERIES = Object.freeze([
  'install',
  'build',
  'coldStart',
  'structuralRemaining',
]);

const SETUP_STEP = /setup-node-pnpm/u;
const CHECKOUT_STEP = /actions\/checkout@/u;
const BUILD_JOB = 'Build + Layout (combined)';
const BUILD_STEP = 'Build exact combined head';
const STRUCTURAL_STEP = 'Run structural ci-fast lane';
const REMAINING_JOB = /^ci-fast \(remaining shard \d+\/\d+\)$/u;

function elapsedSeconds(startedAt, completedAt) {
  const start = Date.parse(startedAt);
  const end = Date.parse(completedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, (end - start) / 1000);
}

function successfulStep(job, predicate) {
  return (job.steps ?? []).find(
    step => step.conclusion === 'success' && predicate(step.name ?? '')
  );
}

/**
 * Extract one merge-group run's step samples from a jobs payload.
 * Missing required steps return null for that series so the caller can skip
 * incomplete runs instead of inventing a duration.
 * @param {readonly object[]} jobs
 */
export function extractStepSamples(jobs) {
  const list = Array.isArray(jobs) ? jobs : [];
  const buildJob = list.find(job => job.name === BUILD_JOB);
  const remaining = list.filter(job => REMAINING_JOB.test(job.name ?? ''));

  const installStep = buildJob
    ? successfulStep(buildJob, name => SETUP_STEP.test(name))
    : null;
  const buildStep = buildJob
    ? successfulStep(buildJob, name => name === BUILD_STEP)
    : null;
  const checkoutStep = buildJob
    ? successfulStep(buildJob, name => CHECKOUT_STEP.test(name))
    : null;

  const structuralWalls = remaining
    .map(job => successfulStep(job, name => name === STRUCTURAL_STEP))
    .map(step =>
      step ? elapsedSeconds(step.started_at, step.completed_at) : null
    )
    .filter(value => value !== null);

  return {
    install: installStep
      ? elapsedSeconds(installStep.started_at, installStep.completed_at)
      : null,
    build: buildStep
      ? elapsedSeconds(buildStep.started_at, buildStep.completed_at)
      : null,
    coldStart:
      buildJob && checkoutStep && installStep
        ? elapsedSeconds(buildJob.started_at, installStep.completed_at)
        : null,
    structuralRemaining:
      structuralWalls.length === remaining.length && remaining.length > 0
        ? Math.max(...structuralWalls)
        : null,
  };
}

export function validateStepSeries(baseline) {
  const errors = [];
  if (!baseline?.steps || typeof baseline.steps !== 'object') {
    errors.push('missing required key: steps');
    return errors;
  }
  for (const name of STEP_SERIES) {
    const series = baseline.steps[name];
    if (!series || typeof series !== 'object') {
      errors.push(`steps.${name} must be an object`);
      continue;
    }
    if (typeof series.p95Seconds !== 'number' || series.p95Seconds <= 0) {
      errors.push(`steps.${name}.p95Seconds must be a positive number`);
    }
    if (
      typeof series.marginFraction !== 'number' ||
      series.marginFraction < 0
    ) {
      errors.push(`steps.${name}.marginFraction must be a non-negative number`);
    }
  }
  return errors;
}

/**
 * Compare measured per-step p95 values against the committed ceilings.
 * @param {Record<string, number[]>} samplesBySeries
 * @param {object} baseline
 */
export function checkStepRatchet(samplesBySeries, baseline) {
  const errors = validateStepSeries(baseline);
  if (errors.length > 0) {
    return { ok: false, errors, rows: [] };
  }
  const rows = [];
  for (const name of STEP_SERIES) {
    const samples = (samplesBySeries[name] ?? []).filter(
      value => typeof value === 'number' && Number.isFinite(value)
    );
    const series = baseline.steps[name];
    const measured = computeP95(samples);
    const ceiling = series.p95Seconds * (1 + series.marginFraction);
    const ok = samples.length > 0 && measured <= ceiling;
    rows.push({
      name,
      sampleSize: samples.length,
      measuredP95Seconds: measured,
      baselineP95Seconds: series.p95Seconds,
      ceilingSeconds: ceiling,
      ok,
      reason:
        samples.length === 0
          ? 'no successful samples'
          : ok
            ? 'within SLO'
            : 'exceeds ceiling',
    });
  }
  return {
    ok: rows.every(row => row.ok),
    errors: [],
    rows,
  };
}
