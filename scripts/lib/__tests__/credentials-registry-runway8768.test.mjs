// Split from credentials-registry.test.mjs (size-500): JOV-8768 declared burn.
import { describe, expect, it } from 'vitest';
import { evaluateRegistry } from '../credentials-registry.mjs';

const gateway = {
  id: 'gateway',
  provider: 'vercel',
  owner: 'tim',
  snapshot: {
    observedAt: '2026-10-20T00:00:00Z',
    balanceUsd: 21,
    totalUsedUsd: 500,
  },
  burnPerDayUsd: { value: 1.4, source: 'operator-estimate' },
};

describe('spend runway (JOV-8768)', () => {
  it('uses declared burn when no live Gateway read exists', () => {
    const { findings, spend: rows } = evaluateRegistry({
      credentials: {
        schema: 'jovie.credentials-registry/v1',
        credentials: [],
        stores: [],
      },
      spend: { schema: 'jovie.spend-ledger/v1', providers: [gateway] },
      nowMs: Date.parse('2026-10-22T00:00:00Z'),
      live: { spend: {} },
    });
    expect(rows[0].burnSource).toBe('operator-estimate');
    expect(rows[0].runwayDays).toBe(15);
    expect(findings).toEqual([]);
  });
});
