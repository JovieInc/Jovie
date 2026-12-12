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

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { PREVIOUS_FILE, OBSERVATION_FILE, STATE_FILE, GITHUB_OUTPUT } =
    process.env;
  const read = async path => JSON.parse(await readFile(path, 'utf8'));
  const result = updateBlockerState(
    await read(PREVIOUS_FILE),
    await read(OBSERVATION_FILE)
  );
  await writeFile(STATE_FILE, `${JSON.stringify(result.state, null, 2)}\n`);
  await appendFile(
    GITHUB_OUTPUT,
    `changed=${result.changed}\nreason=${result.reason}\n`
  );
}
