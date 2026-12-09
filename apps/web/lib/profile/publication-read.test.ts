import { beforeEach, describe, expect, it, vi } from 'vitest';

const { queryMock, neonMock } = vi.hoisted(() => {
  const queryMock = vi.fn();
  return { queryMock, neonMock: vi.fn(() => ({ query: queryMock })) };
});
vi.mock('@neondatabase/serverless', () => ({ neon: neonMock }));

import { PRIVATE_LAUNCH_FIXTURE } from '../synthetic/private-launch-fixture.mts';
import { readProfilePublished } from './publication-read';

beforeEach(() => {
  queryMock.mockReset();
  neonMock.mockClear();
});

describe('readProfilePublished', () => {
  it('does not authorize the private launch handle from a retained public bit', async () => {
    queryMock.mockResolvedValue([{ is_public: true }]);
    await expect(
      readProfilePublished(PRIVATE_LAUNCH_FIXTURE.handle, {
        databaseUrl: 'postgres://x',
      })
    ).resolves.toBe(false);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('does not authorize the registered fixture row at a different handle', async () => {
    queryMock.mockResolvedValue([
      { id: PRIVATE_LAUNCH_FIXTURE.profileId, is_public: true },
    ]);
    await expect(
      readProfilePublished('old-launch-handle', { databaseUrl: 'postgres://x' })
    ).resolves.toBe(false);
  });

  it.each([
    [[{ is_public: true }], true],
    [[{ is_public: 't' }], true],
    [[{ is_public: false }], false],
    [[{ is_public: null }], false],
    [[], false],
  ])('maps %j to %s with one parameterized query', async (rows, expected) => {
    queryMock.mockResolvedValueOnce(rows);
    expect(
      await readProfilePublished('dualipa', { databaseUrl: 'postgres://x' })
    ).toBe(expected);
    expect(queryMock).toHaveBeenCalledWith(expect.stringContaining('$1'), [
      'dualipa',
    ]);
    expect(neonMock).toHaveBeenCalledWith(
      'postgres://x',
      expect.objectContaining({
        fetchOptions: expect.objectContaining({ signal: expect.anything() }),
      })
    );
  });

  it('throws (so callers fail closed) on storage errors and missing config', async () => {
    queryMock.mockRejectedValueOnce(new Error('timeout'));
    await expect(
      readProfilePublished('dualipa', { databaseUrl: 'postgres://x' })
    ).rejects.toThrow('timeout');
    await expect(
      readProfilePublished('dualipa', { databaseUrl: '' })
    ).rejects.toThrow('DATABASE_URL');
  });
});
