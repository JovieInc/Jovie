import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function requireReceipt(condition, message) {
  if (!condition) throw new Error(message);
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function summarize({ method, environment, samples }) {
  requireReceipt(
    ['preview', 'incremental', 'hot-reload'].includes(method),
    'Expected preview, incremental, or hot-reload'
  );
  for (const key of [
    'mac',
    'xcode',
    'udid',
    'runtime',
    'baseSha',
    'worktree',
  ]) {
    requireReceipt(text(environment?.[key]), `Missing environment.${key}`);
  }
  requireReceipt(
    Array.isArray(samples) && samples.length === 22,
    'Expected one cold, one first-save, and 20 warm samples'
  );

  const sourceHashes = new Set();
  const markers = new Set();
  const elapsed = samples.map((sample, index) => {
    const phase = ['cold', 'first-save'][index] ?? 'warm';
    const {
      sourceSha256,
      marker,
      observedMarker,
      evidence,
      startMs,
      visibleMs,
      pid,
      state,
    } = sample;
    const label = `${phase} sample ${index + 1}`;
    requireReceipt(sample.phase === phase, `${label}: unexpected phase`);
    requireReceipt(
      /^[a-f0-9]{64}$/.test(sourceSha256) && !sourceHashes.has(sourceSha256),
      `${label}: expected unique saved source hash`
    );
    requireReceipt(
      text(marker) &&
        marker === observedMarker &&
        !markers.has(marker) &&
        text(evidence),
      `${label}: expected unique visible marker and evidence reference`
    );
    requireReceipt(
      Number.isFinite(startMs) &&
        Number.isFinite(visibleMs) &&
        startMs >= 0 &&
        visibleMs > startMs &&
        (index === 0 || startMs >= samples[index - 1].visibleMs),
      `${label}: invalid or overlapping timestamps`
    );
    requireReceipt(
      Number.isSafeInteger(pid) && pid > 0 && text(state),
      `${label}: missing PID or state`
    );
    sourceHashes.add(sourceSha256);
    markers.add(marker);
    return visibleMs - startMs;
  });

  const warm = elapsed.slice(2).sort((a, b) => a - b);
  const p50Ms = warm[Math.ceil(warm.length * 0.5) - 1];
  const p95Ms = warm[Math.ceil(warm.length * 0.95) - 1];
  const warmPidStable = samples
    .slice(2)
    .every(sample => sample.pid === samples[1].pid);
  const warmStateStable = samples
    .slice(2)
    .every(sample => sample.state === samples[1].state);
  return {
    method,
    environment,
    coldMs: elapsed[0],
    firstSaveMs: elapsed[1],
    warm: {
      n: warm.length,
      p50Ms,
      p95Ms,
      warmPidStable,
      warmStateStable,
      meetsLatencyTarget: p50Ms <= 1500 && p95Ms <= 3000,
    },
  };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    if (process.argv.length !== 3)
      throw new Error('Usage: node simulator-edit-loop.mjs RECEIPT.json');
    const receipt = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    console.log(JSON.stringify(summarize(receipt), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
