import { beforeEach, describe, expect, it, vi } from 'vitest';
import { probePreviewOnce } from './preview-receipts';

const { attempt, receipts } = vi.hoisted(() => ({
  attempt: vi.fn(),
  receipts: new Map<string, string>(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/redis-operability', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/redis-operability')>()),
  probeRedisOperability: attempt,
}));
vi.mock('@/lib/redis', () => ({}));
vi.mock('drizzle-orm', () => ({ eq: (_: unknown, id: string) => id }));
vi.mock('@/lib/db/schema/better-auth', () => ({
  baVerifications: { id: 'id', value: 'value' },
}));
vi.mock('@/lib/db', () => ({
  db: {
    insert: () => ({
      values: ({ id, value }: { id: string; value: string }) => ({
        onConflictDoNothing: () => ({
          returning: () => {
            if (receipts.has(id)) return [];
            receipts.set(id, value);
            return [{ id }];
          },
        }),
      }),
    }),
    update: () => ({
      set: ({ value }: { value: string }) => ({
        where: (id: string) => receipts.set(id, value),
      }),
    }),
    select: () => ({
      from: () => ({
        where: (id: string) => ({ limit: () => [{ value: receipts.get(id) }] }),
      }),
    }),
  },
}));

describe('scripted preview probe', () => {
  beforeEach(() => {
    receipts.clear();
    attempt.mockReset();
  });
  it('reuses a successful result only for the same deployment', async () => {
    const result = { status: 'healthy', latencyMs: 7 };
    attempt.mockResolvedValue(result);
    await expect(probePreviewOnce('first')).resolves.toEqual(result);
    await expect(probePreviewOnce('first')).resolves.toEqual(result);
    expect(attempt).toHaveBeenCalledExactlyOnceWith({ deployProbe: true });
    await probePreviewOnce('second');
    expect(attempt).toHaveBeenCalledTimes(2);
  });
  it('does not spend another probe or report success after failure', async () => {
    attempt.mockRejectedValue(new Error('quota'));
    await expect(probePreviewOnce('first')).rejects.toThrow('quota');
    await expect(probePreviewOnce('first')).rejects.toMatchObject({
      kind: 'unavailable',
    });
    await expect(probePreviewOnce(undefined)).rejects.toMatchObject({
      kind: 'not_configured',
    });
    expect(attempt).toHaveBeenCalledOnce();
  });
});
