import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createApiClient } from '../../../packages/api-client/client.ts';
import { MemoryLedgerStore } from '../../../packages/api-client/store.ts';
import {
  observeProductionFreshnessProof,
  runLiveness as runLivenessImpl,
} from '../../automation-liveness.mjs';
import { livenessDecisions, loadRegistry } from '../automation-registry.mjs';

// JOV-9997 / JOV-16953: a transient build-info blip used to file a P0
// (`live-sha-unreadable`) even though the gate's next 20-minute bucket would
// have read a healthy endpoint. These tests pin the in-process retry: the
// induced failure reproduces without the repair and heals with it, while a
// persistent failure still fails closed.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const registry = loadRegistry(repoRoot);

const NOW = Date.parse('2026-10-20T19:35:00Z');
const iso = minutesAgo => new Date(NOW - minutesAgo * 60_000).toISOString();
const MAIN = 'a'.repeat(40);

function runLiveness(options) {
  return runLivenessImpl({
    // Keep the suite off the network.
    lsRemote: async () => null,
    ...options,
    githubClient: createApiClient({
      provider: 'github',
      credential: 'test',
      fetch: options.fetchImpl,
      store: new MemoryLedgerStore(),
      now: () => NOW,
      sleep: async () => {},
      random: () => 0,
    }),
  });
}

function fakeFetch(routes) {
  return async input => {
    const url = String(input);
    const hit = Object.entries(routes).find(([key]) => url.includes(key));
    if (!hit) return new Response('{}', { status: 404 });
    const value = typeof hit[1] === 'function' ? hit[1](url) : hit[1];
    if (value instanceof Response) return value;
    if (typeof value === 'number') return new Response('{}', { status: value });
    return new Response(JSON.stringify(value), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

function mainRef(sha) {
  return { ref: 'refs/heads/main', object: { type: 'commit', sha } };
}

function only(...ids) {
  const entries = registry.entries.filter(entry => ids.includes(entry.id));
  expect(entries.map(entry => entry.id).sort()).toEqual([...ids].sort());
  return { ...registry, entries };
}

function rowFor(report, id) {
  return report.results.find(row => row.id === id);
}

describe('production freshness build-info retry (JOV-9997)', () => {
  // The repair: one transient 5xx on the build-info read is retried in-process
  // and the heartbeat reports fresh instead of filing a false P0.
  it('repairs a transient build-info blip in-process instead of filing silence', async () => {
    let buildCalls = 0;
    const { report } = await runLiveness({
      registry: only('derived:jovie:production-promotion'),
      nowMs: NOW,
      fetchImpl: fakeFetch({
        'jov.ie/api/health/build-info': () => {
          buildCalls += 1;
          return buildCalls === 1 ? 503 : { commitSha: MAIN };
        },
        '/git/ref/heads/main': mainRef(MAIN),
      }),
    });
    expect(buildCalls).toBe(2);
    expect(rowFor(report, 'derived:jovie:production-promotion')).toMatchObject({
      status: 'fresh',
      reason: 'production-current',
      lastProofAt: iso(0),
    });
    expect(livenessDecisions(report)).toEqual([]);
  });

  // The induced failure without the repair: with the retry budget forced to a
  // single attempt, the same transient blip is silence again.
  it('without the in-process retry, the same transient blip is silence (induced failure)', async () => {
    let buildCalls = 0;
    const proof = await observeProductionFreshnessProof(
      // The probe consumes entry.receipt, not the whole registry entry.
      only('derived:jovie:production-promotion').entries[0].receipt,
      {
        fetchImpl: fakeFetch({
          'jov.ie/api/health/build-info': () => {
            buildCalls += 1;
            return buildCalls === 1 ? 503 : { commitSha: MAIN };
          },
          '/git/ref/heads/main': mainRef(MAIN),
        }),
        token: '',
        nowMs: NOW,
        githubClient: createApiClient({
          provider: 'github',
          credential: 'test',
          fetch: async () => new Response('{}', { status: 404 }),
          store: new MemoryLedgerStore(),
          now: () => NOW,
          sleep: async () => {},
          random: () => 0,
        }),
        lsRemote: async () => null,
        buildInfoAttempts: 1,
      }
    );
    expect(buildCalls).toBe(1);
    expect(proof).toMatchObject({ ok: false, reason: 'live-sha-unreadable' });
  });

  // Fails closed on a 4xx too: an authoritative answer never earns a retry,
  // so a single call decides the verdict.
  it('a 4xx build-info answer fails closed on the first read without a retry', async () => {
    let buildCalls = 0;
    const proof = await observeProductionFreshnessProof(
      // The probe consumes entry.receipt, not the whole registry entry.
      only('derived:jovie:production-promotion').entries[0].receipt,
      {
        fetchImpl: fakeFetch({
          'jov.ie/api/health/build-info': () => {
            buildCalls += 1;
            return 404;
          },
          '/git/ref/heads/main': mainRef(MAIN),
        }),
        token: '',
        nowMs: NOW,
        githubClient: createApiClient({
          provider: 'github',
          credential: 'test',
          fetch: async () => new Response('{}', { status: 404 }),
          store: new MemoryLedgerStore(),
          now: () => NOW,
          sleep: async () => {},
          random: () => 0,
        }),
        lsRemote: async () => null,
      }
    );
    expect(buildCalls).toBe(1);
    expect(proof).toMatchObject({ ok: false, reason: 'live-sha-unreadable' });
  });

  // Fails closed: a persistent outage is still silence, never health.
  it('a persistent build-info outage still fails closed after the retry', async () => {
    let buildCalls = 0;
    const proof = await observeProductionFreshnessProof(
      // The probe consumes entry.receipt, not the whole registry entry.
      only('derived:jovie:production-promotion').entries[0].receipt,
      {
        fetchImpl: fakeFetch({
          'jov.ie/api/health/build-info': () => {
            buildCalls += 1;
            return 503;
          },
          '/git/ref/heads/main': mainRef(MAIN),
        }),
        token: '',
        nowMs: NOW,
        githubClient: createApiClient({
          provider: 'github',
          credential: 'test',
          fetch: async () => new Response('{}', { status: 404 }),
          store: new MemoryLedgerStore(),
          now: () => NOW,
          sleep: async () => {},
          random: () => 0,
        }),
        lsRemote: async () => null,
      }
    );
    expect(buildCalls).toBe(2);
    expect(proof).toMatchObject({ ok: false, reason: 'live-sha-unreadable' });
  });
});
