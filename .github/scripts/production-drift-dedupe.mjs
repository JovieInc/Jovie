#!/usr/bin/env node

import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const validState = value =>
  value &&
  value.version === 1 &&
  value.blockers &&
  typeof value.blockers === 'object' &&
  !Array.isArray(value.blockers);

export function updateBlockerState(previous, observation) {
  if (!validState(previous)) {
    throw new Error('production drift blocker state is missing or malformed');
  }
  if (!observation || typeof observation !== 'object') {
    throw new Error('production drift observation is missing or malformed');
  }
  const state = structuredClone(previous);
  const receipt = observation.blocker;
  if (observation.plan?.state === 'unknown') {
    return { state, changed: false, reason: 'observation-unknown' };
  }
  if (!receipt)
    return { state, changed: false, reason: 'no-actionable-blocker' };
  if (
    typeof receipt.fingerprint !== 'string' ||
    !/^[a-f0-9]{16}$/.test(receipt.fingerprint) ||
    typeof receipt.stage !== 'string' ||
    typeof receipt.configGeneration !== 'string' ||
    typeof receipt.gate !== 'string' ||
    typeof receipt.cause !== 'string' ||
    typeof receipt.owner !== 'string' ||
    typeof receipt.evidence?.detail !== 'string'
  ) {
    throw new Error('production drift blocker receipt is malformed');
  }
  const existing = state.blockers[receipt.fingerprint];
  if (existing?.cause === receipt.cause) {
    return {
      state,
      changed: false,
      reason: 'same-cause-first-receipt-retained',
    };
  }
  state.blockers[receipt.fingerprint] = receipt;
  return {
    state,
    changed: true,
    reason: existing ? 'cause-changed' : 'new-blocker',
  };
}

const SOURCE = 'production-continuity.yml';
export const LAG_FINGERPRINT = 'release-lag';

/** One issue per cause: a new cause never lands on an old, already-open one. */
export function remediationFingerprint(receipt) {
  const slug = (receipt.gate.split(' / ').at(-1) ?? '')
    .split('/')
    .at(-1)
    .replace(/\.(?:spec|test)\.[cm]?[jt]sx?$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '');
  return `release-blocked-${slug || 'gate'}-${receipt.fingerprint.slice(0, 6)}`;
}

const lagLine = observation => {
  const main = observation.metrics?.find(metric => metric.against === 'main');
  if (!main) return 'Production lag is unknown.';
  const minutes = main.production_lag_minutes;
  return `jov.ie is ${main.production_lag_commits ?? 'an unknown number of'} merges behind main${
    Number.isFinite(minutes)
      ? `, the oldest ${Math.round(minutes)} minutes old`
      : ''
  }.`;
};

/**
 * What to tell the repair queue about this observation: a red for a blocker it
 * has not heard of, a green for each one production has since moved past, and
 * the lag alarm itself when nothing more exact explains it.
 */
export function planReports({ previous, updated, observation }) {
  if (observation.plan?.state === 'unknown') {
    return { state: updated.state, reports: [] };
  }
  const state = structuredClone(updated.state);
  const current = observation.blocker?.fingerprint;
  const reports = [];
  const receipt = current ? state.blockers[current] : null;
  if (receipt && !receipt.reported) {
    const proof = receipt.evidence.runId
      ? `https://github.com/${observation.repository ?? 'JovieInc/Jovie'}/actions/runs/${receipt.evidence.runId}`
      : '';
    reports.push({
      conclusion: 'failure',
      fingerprint: remediationFingerprint(receipt),
      source: SOURCE,
      runUrl: proof,
      detail: [
        `A release stopped at ${receipt.gate} (${receipt.stage}, ${receipt.cause}).`,
        lagLine(observation),
        observation.firstBadPr
          ? `First failed with ${observation.firstBadPr}.`
          : '',
        'If the product is right and the check is out of date, fix the check in the same change that proves it. Never skip it.',
      ]
        .filter(Boolean)
        .join(' '),
    });
    receipt.reported = remediationFingerprint(receipt);
  }
  const open = Array.isArray(observation.openGenerations)
    ? new Set(observation.openGenerations)
    : null;
  for (const [fingerprint, prior] of Object.entries(previous.blockers)) {
    if (fingerprint === current || !open) continue;
    const generation = prior.evidence?.generation;
    if (observation.plan?.state !== 'current' && open.has(generation)) continue;
    delete state.blockers[fingerprint];
    // Receipts from before reporting never had an issue to resolve.
    if (prior.reported) {
      reports.push({
        conclusion: 'success',
        fingerprint: prior.reported,
        source: SOURCE,
        runUrl: '',
        detail: 'Production moved past the blocked release.',
      });
    }
  }
  const lagging = observation.plan?.alert === true && !observation.blocker;
  if (lagging && !state.lagReported) {
    reports.push({
      conclusion: 'failure',
      fingerprint: LAG_FINGERPRINT,
      source: SOURCE,
      runUrl: '',
      detail: `${lagLine(observation)} No failed release explains it, so look for one that is waiting or was never started.`,
    });
    state.lagReported = true;
  } else if (state.lagReported && observation.plan?.alert !== true) {
    reports.push({
      conclusion: 'success',
      fingerprint: LAG_FINGERPRINT,
      source: SOURCE,
      runUrl: '',
      detail: lagLine(observation),
    });
    delete state.lagReported;
  }
  return { state, reports };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const {
    PREVIOUS_FILE,
    OBSERVATION_FILE,
    STATE_FILE,
    REPORTS_FILE,
    GITHUB_OUTPUT,
  } = process.env;
  const read = async path => JSON.parse(await readFile(path, 'utf8'));
  const previous = await read(PREVIOUS_FILE);
  const observation = await read(OBSERVATION_FILE);
  const updated = updateBlockerState(previous, observation);
  const { state, reports } = planReports({ previous, updated, observation });
  await writeFile(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
  await writeFile(REPORTS_FILE, `${JSON.stringify(reports, null, 2)}\n`);
  // Receipts recorded before reporting existed drop out without a report.
  const changed = JSON.stringify(state) !== JSON.stringify(previous);
  await appendFile(
    GITHUB_OUTPUT,
    `changed=${changed}\nreports=${reports.length}\nreason=${updated.reason}\n`
  );
}
