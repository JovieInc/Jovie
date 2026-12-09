import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summarize } from './simulator-edit-loop.mjs';

function receipt() {
  return {
    method: 'hot-reload',
    environment: {
      mac: 'test Mac',
      xcode: 'test Xcode',
      udid: 'test UDID',
      runtime: 'test runtime',
      baseSha: 'test SHA',
      worktree: 'test worktree',
    },
    samples: Array.from({ length: 22 }, (_, index) => ({
      phase: ['cold', 'first-save'][index] ?? 'warm',
      sourceSha256: index.toString(16).padStart(64, '0'),
      marker: `qr-${index}`,
      observedMarker: `qr-${index}`,
      evidence: `frame-${index}.png`,
      startMs: index * 10000,
      visibleMs: index * 10000 + index * 100 + 1000,
      pid: 42,
      state: 'dashboard-scrolled-to-qr',
    })),
  };
}

test('reports nearest-rank percentiles and separates latency from continuity', () => {
  const input = receipt();
  input.samples[21].pid++;
  input.samples[21].state = 'dashboard-top';
  assert.deepEqual(summarize(input).warm, {
    n: 20,
    p50Ms: 2100,
    p95Ms: 3000,
    warmPidStable: false,
    warmStateStable: false,
    meetsLatencyTarget: false,
  });

  for (const sample of input.samples.slice(2))
    sample.visibleMs = sample.startMs + 1500;
  assert.equal(summarize(input).warm.meetsLatencyTarget, true);
});

test('rejects missing samples, stale frames, reused source hashes and overlapping clocks', () => {
  const mutations = [
    [/20 warm samples/, input => input.samples.pop()],
    [
      /visible marker/,
      input => {
        input.samples[3].observedMarker = 'qr-2';
      },
    ],
    [
      /saved source hash/,
      input => {
        input.samples[3].sourceSha256 = input.samples[2].sourceSha256;
      },
    ],
    [
      /overlapping timestamps/,
      input => {
        input.samples[3].startMs = input.samples[2].startMs;
      },
    ],
  ];
  for (const [message, mutate] of mutations) {
    const input = receipt();
    mutate(input);
    assert.throws(() => summarize(input), message);
  }
});
