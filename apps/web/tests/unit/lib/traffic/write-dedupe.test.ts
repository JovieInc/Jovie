import { beforeEach, describe, expect, it, vi } from 'vitest';

const count = vi.fn();

vi.mock('@sentry/nextjs', () => ({
  metrics: { count: (...args: unknown[]) => count(...args) },
}));

const { claimTrafficWrite } = await import('@/lib/traffic/write-dedupe');

function storeReturning(result: unknown) {
  return { set: vi.fn().mockResolvedValue(result) };
}

function emitted() {
  return count.mock.calls.map(([, value, options]) => ({
    value,
    ...(options as { attributes: Record<string, string> }),
  }));
}

describe('claimTrafficWrite', () => {
  beforeEach(() => {
    count.mockClear();
  });

  it('claims once and reports the claim where production can read it', async () => {
    const store = storeReturning('OK');

    await expect(
      claimTrafficWrite(['px', 'profile', 'session'], 60_000, store)
    ).resolves.toBe('claimed');

    expect(store.set).toHaveBeenCalledWith(
      expect.stringContaining('traffic-write:v1:'),
      '1',
      { nx: true, px: 60_000 }
    );
    expect(emitted()).toEqual([
      {
        value: 1,
        attributes: { surface: 'px', claim: 'claimed' },
      },
    ]);
  });

  it('reports a duplicate so the window size can be measured, not guessed', async () => {
    await expect(
      claimTrafficWrite(['px', 'profile'], 60_000, storeReturning(null))
    ).resolves.toBe('duplicate');

    expect(emitted()).toEqual([
      { value: 1, attributes: { surface: 'px', claim: 'duplicate' } },
    ]);
  });

  it('counts an absent store as unavailable and fails open', async () => {
    await expect(
      claimTrafficWrite(['acquisition', 'id'], 60_000, null)
    ).resolves.toBe('unavailable');

    expect(emitted()).toEqual([
      {
        value: 1,
        attributes: { surface: 'acquisition', claim: 'unavailable' },
      },
    ]);
  });

  it('counts a Redis throw as unavailable and still writes', async () => {
    const store = { set: vi.fn().mockRejectedValue(new Error('quota')) };

    await expect(
      claimTrafficWrite(['px', 'profile'], 60_000, store)
    ).resolves.toBe('unavailable');

    expect(emitted()).toEqual([
      { value: 1, attributes: { surface: 'px', claim: 'unavailable' } },
    ]);
  });

  it.each([
    { store: storeReturning('OK'), claim: 'claimed' },
    { store: storeReturning(null), claim: 'duplicate' },
    { store: null, claim: 'unavailable' },
    {
      store: { set: vi.fn().mockRejectedValue(new Error('Redis unavailable')) },
      claim: 'unavailable',
    },
  ])('preserves $claim when the counter throws', async ({ store, claim }) => {
    count.mockImplementationOnce(() => {
      throw new Error('Metrics unavailable');
    });

    await expect(
      claimTrafficWrite(['px', 'profile'], 60_000, store)
    ).resolves.toBe(claim);
    expect(count).toHaveBeenCalledTimes(1);
  });
});
