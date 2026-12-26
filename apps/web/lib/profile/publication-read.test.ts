import { beforeEach, describe, expect, it, vi } from 'vitest';

const { queryMock, neonMock } = vi.hoisted(() => {
  const queryMock = vi.fn();
  return { queryMock, neonMock: vi.fn(() => ({ query: queryMock })) };
});
vi.mock('@neondatabase/serverless', () => ({ neon: neonMock }));

import { PRIVATE_LAUNCH_FIXTURE } from '../synthetic/private-launch-fixture.ts';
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
    [[{ is_public: true, run_allowed: true }], true],
    [[{ is_public: 't', run_allowed: true }], true],
    [[{ is_public: false, run_allowed: true }], false],
    [[{ is_public: null, run_allowed: true }], false],
    [[{ is_public: true, run_allowed: false }], false],
    [[{ is_public: true }], false],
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

  it('rechecks the lease before serving even a warm test profile', async () => {
    const row = {
      is_public: true,
      owner_email: 'walk@example.com',
      run_allowed: true,
      run_scoped: true,
      signup_walk: true,
    };
    queryMock
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce([{ ...row, run_allowed: false }])
      .mockResolvedValueOnce([
        { ...row, signup_walk: false, run_scoped: false },
      ])
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce([{ ...row, is_public: false }]);
    const read = (denyRunScoped = false) =>
      readProfilePublished('walkartist', {
        databaseUrl: 'postgres://x',
        denyRunScoped,
      });
    expect(await read()).toBe(true);
    expect(await read()).toBe(false);
    expect(await read()).toBe(false);
    expect(await read(true)).toBe(false);
    expect(await read()).toBe(false);
  });

  it('never approves cacheable discovery for a run-owned profile', async () => {
    queryMock.mockResolvedValue([
      { is_public: true, run_allowed: true, run_scoped: true },
    ]);
    await expect(
      readProfilePublished('run-profile', {
        databaseUrl: 'postgres://x',
        denyRunScoped: true,
      })
    ).resolves.toBe(false);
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
