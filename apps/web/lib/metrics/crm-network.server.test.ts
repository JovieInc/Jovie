import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db/legacy-transaction', () => ({
  runLegacyDbTransaction: vi.fn(async () => {
    throw new Error('tests inject the reader');
  }),
}));

import {
  assertCountOnlyQuery,
  CRM_NETWORK_METRIC_FIELDS,
  CRM_NETWORK_METRIC_SQL,
  emitCrmNetworkMetric,
  parseCountOnlyResult,
} from './crm-network.server';

const totals = Object.fromEntries(
  CRM_NETWORK_METRIC_FIELDS.map((field, index) => [field, String(index)])
);

describe('crm network metric guard', () => {
  it('accepts the shipped aggregate query', () => {
    expect(() => assertCountOnlyQuery(CRM_NETWORK_METRIC_SQL)).not.toThrow();
    expect(CRM_NETWORK_METRIC_SQL).toMatch(/^SELECT\b/u);
    expect(CRM_NETWORK_METRIC_SQL).toMatch(/\nFROM contacts$/u);
  });

  it.each([
    ['a write', "UPDATE contacts SET segment = 'network'"],
    [
      'a write behind a CTE',
      'WITH x AS (DELETE FROM contacts RETURNING 1) SELECT count(*) FROM x',
    ],
    [
      'a second statement',
      'SELECT count(*) FROM contacts; DROP TABLE contacts',
    ],
    ['a session change', "SELECT set_config('x', '1', false) FROM contacts"],
    ['a lock function', 'SELECT pg_advisory_lock(1), count(*) FROM contacts'],
    ['a select into', 'SELECT count(*) INTO copy_table FROM contacts'],
  ])('refuses %s', (_label, query) => {
    expect(() => assertCountOnlyQuery(query)).toThrow(/crm metric guard/u);
  });

  it('refuses row-returning results', () => {
    expect(() => parseCountOnlyResult([totals, totals])).toThrow(
      'expected exactly one aggregate row'
    );
    expect(() => parseCountOnlyResult([])).toThrow(
      'expected exactly one aggregate row'
    );
  });

  it('refuses personal fields and non-count values', () => {
    expect(() =>
      parseCountOnlyResult([{ ...totals, primary_handle: 'synthetic-handle' }])
    ).toThrow('unexpected columns');
    expect(() =>
      parseCountOnlyResult([{ ...totals, total_contacts: 'ada' }])
    ).toThrow('total_contacts is not a count');
    expect(() =>
      parseCountOnlyResult([{ ...totals, network_segment: -1 }])
    ).toThrow('network_segment is not a count');
  });

  it('parses bigint strings into counts', () => {
    expect(parseCountOnlyResult([totals]).distinct_people).toBe(1);
  });
});

describe('emitCrmNetworkMetric', () => {
  it('skips outside production without reading', async () => {
    const read = vi.fn();
    await expect(
      emitCrmNetworkMetric({ vercelEnv: 'preview', read })
    ).resolves.toEqual({ skipped: true, reason: 'not_production' });
    expect(read).not.toHaveBeenCalled();
  });

  it('writes one stderr line of totals and a timestamp in production', async () => {
    const lines: string[] = [];
    const read = vi.fn(async () => [totals]);
    const result = await emitCrmNetworkMetric({
      vercelEnv: 'production',
      now: new Date('2026-12-18T00:00:00.000Z'),
      read,
      write: line => lines.push(line),
    });

    expect(read).toHaveBeenCalledWith(CRM_NETWORK_METRIC_SQL);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toEqual({
      event: 'crm_network_metric',
      schema: 'jovie.crm-network-metric/v1',
      measuredAt: '2026-12-18T00:00:00.000Z',
      counts: parseCountOnlyResult([totals]),
    });
    expect(result).toMatchObject({ counts: { total_contacts: 0 } });
  });

  it('publishes nothing when the result is not count-only', async () => {
    const write = vi.fn();
    await expect(
      emitCrmNetworkMetric({
        vercelEnv: 'production',
        read: async () => [totals, totals],
        write,
      })
    ).rejects.toThrow('expected exactly one aggregate row');
    expect(write).not.toHaveBeenCalled();
  });
});
