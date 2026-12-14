import { describe, expect, it } from 'vitest';
import { unchangedPollInterval } from './unchanged-polling';

type QueryState = {
  data: unknown;
  dataUpdatedAt: number;
  dataUpdateCount: number;
};

function query(data: unknown): { state: QueryState } {
  return {
    state: { data, dataUpdatedAt: 1, dataUpdateCount: 1 },
  };
}

describe('unchangedPollInterval', () => {
  it('backs off for identical data and resets when the data changes', () => {
    const instance = query({ items: ['first'] });

    expect(unchangedPollInterval(instance, 60_000)).toBe(60_000);

    instance.state.data = { items: ['first'] };
    instance.state.dataUpdatedAt += 1;
    instance.state.dataUpdateCount += 1;
    expect(unchangedPollInterval(instance, 60_000)).toBe(120_000);

    instance.state.data = { items: ['first'] };
    instance.state.dataUpdatedAt += 1;
    instance.state.dataUpdateCount += 1;
    expect(unchangedPollInterval(instance, 60_000)).toBe(240_000);

    instance.state.data = { items: ['second'] };
    instance.state.dataUpdatedAt += 1;
    instance.state.dataUpdateCount += 1;
    expect(unchangedPollInterval(instance, 60_000)).toBe(60_000);
  });

  it('caps the interval and does not back off without successful data updates', () => {
    const instance = query({ items: [] });

    unchangedPollInterval(instance, 5 * 60_000);
    for (let update = 0; update < 10; update += 1) {
      instance.state.data = { items: [] };
      instance.state.dataUpdatedAt += 1;
      instance.state.dataUpdateCount += 1;
      unchangedPollInterval(instance, 5 * 60_000);
    }
    expect(unchangedPollInterval(instance, 5 * 60_000)).toBe(20 * 60_000);

    const empty = query(undefined);
    expect(unchangedPollInterval(empty, 5 * 60_000)).toBe(5 * 60_000);
  });
});
