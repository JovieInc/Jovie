import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../../../packages/api-client/client.ts';
import { MemoryLedgerStore } from '../../../packages/api-client/store.ts';
import { runLiveness as runLivenessImpl } from '../../automation-liveness.mjs';
import { livenessDecisions } from '../automation-registry.mjs';

// Intake is mocked so these tests never reach Linear.
vi.mock('../remediation-signal.mjs', () => ({
  applyRemediationDecisionWithRetry: vi.fn(async () => ({ ok: true })),
}));
const NOW = Date.parse('2026-10-20T19:35:00Z');
const iso = minutesAgo => new Date(NOW - minutesAgo * 60_000).toISOString();
const ID = 'derived:summer:read-path';
const HEALTH = 'https://summer.jov.ie/runtime/v1/health';

/** A json-timestamp receipt whose okPath accepts `verified` and `stale`. */
const registry = {
  entries: [
    {
      id: ID,
      status: 'live',
      owner: 'summer',
      runsAs: 'summer',
      host: 'vercel',
      trigger: { kind: 'derived', repo: 'JovieInc/summer-config' },
      purpose: 'Fixture: a provider read receipt with an okPath allow-list.',
      metric: 'provider read receipt freshness',
      receipt: {
        kind: 'json-timestamp',
        url: HEALTH,
        path: 'receiptFreshness.providerRead.observedAt',
        okPath: 'receiptFreshness.providerRead.status',
        okValues: ['verified', 'stale'],
      },
      maxStalenessMinutes: 60,
      killSwitch: 'fixture',
      critical: true,
      heartbeat: { maxSilenceMinutes: 60, escalationOwner: 'gem' },
    },
  ],
};

function runLiveness(options) {
  return runLivenessImpl({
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

function fakeFetch(body) {
  return async input =>
    String(input).startsWith(HEALTH)
      ? Response.json(body)
      : new Response('{}', { status: 404 });
}

const rowFor = report => report.results.find(row => row.id === ID);

describe('okPath receipt liveness', () => {
  // JOV-8799: Summer's observeReceipt reports a succeeded read as `stale`
  // once it is older than the 10-minute provider TTL. This dead-man keeps
  // its own 60-minute silence budget and still rejects unknown or failed reads.
  it.each([
    ['verified', 5, 'fresh'],
    ['stale', 11, 'fresh'],
    ['stale', 59, 'fresh'],
    ['stale', 60, 'fresh'],
    ['stale', 61, 'stale'],
    ['verified', 61, 'stale'],
    ['unknown', 1, 'missing'],
    ['failed', 1, 'missing'],
    [undefined, 1, 'missing'],
  ])(
    'okPath read status %s at age %im respects the heartbeat budget (%s)',
    async (status, ageMinutes, expected) => {
      const { report } = await runLiveness({
        registry,
        nowMs: NOW,
        fetchImpl: fakeFetch({
          receiptFreshness: {
            providerRead: { status, observedAt: iso(ageMinutes) },
          },
        }),
      });
      const accepted = status === 'verified' || status === 'stale';
      expect(rowFor(report)).toMatchObject({
        status: expected,
        budgetMinutes: 60,
        lastProofAt: accepted ? iso(ageMinutes) : null,
        ageMinutes: accepted ? ageMinutes : null,
      });
      expect(livenessDecisions(report).map(row => row.action)).toEqual(
        expected === 'fresh' ? [] : ['red']
      );
      expect(
        livenessDecisions(report, {
          'automation-liveness-derived-summer-read-path': 'red',
        }).map(row => row.action)
      ).toEqual([expected === 'fresh' ? 'green' : 'red']);
    }
  );

  it.each([null, undefined, 'invalid'])(
    'a stale okPath receipt without a valid timestamp (%s) is red',
    async observedAt => {
      const { report } = await runLiveness({
        registry,
        nowMs: NOW,
        fetchImpl: fakeFetch({
          receiptFreshness: { providerRead: { status: 'stale', observedAt } },
        }),
      });
      expect(rowFor(report).status).toBe('missing');
      expect(livenessDecisions(report)[0].action).toBe('red');
    }
  );
});
