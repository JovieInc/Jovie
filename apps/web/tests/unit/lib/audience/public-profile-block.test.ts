import { addAbortListener } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createFingerprintEdge: vi.fn(),
  select: vi.fn(),
  and: vi.fn(() => 'and-clause'),
  eq: vi.fn((_column: unknown, _value: unknown) => 'eq-clause'),
  exists: vi.fn(() => 'exists-clause'),
  isNull: vi.fn(() => 'is-null-clause'),
  getRedis: vi.fn(),
  addBreadcrumb: vi.fn(),
  withTimeout: vi.fn(),
}));

vi.mock('server-only', () => ({}));

vi.mock('@/lib/db/query-timeout', () => ({
  withTimeout: mocks.withTimeout,
  QueryTimeoutError: class QueryTimeoutError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'QueryTimeoutError';
    }
  },
}));

vi.mock('@sentry/nextjs', () => ({
  addBreadcrumb: mocks.addBreadcrumb,
}));

vi.mock('@/lib/audience/fingerprint', () => ({
  createFingerprintEdge: mocks.createFingerprintEdge,
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: mocks.select,
  },
}));

vi.mock('drizzle-orm', () => ({
  and: mocks.and,
  eq: mocks.eq,
  exists: mocks.exists,
  isNull: mocks.isNull,
}));

vi.mock('@/lib/db/schema/analytics', () => ({
  audienceBlocks: {
    id: 'audienceBlocks.id',
    creatorProfileId: 'audienceBlocks.creatorProfileId',
    fingerprint: 'audienceBlocks.fingerprint',
    unblockedAt: 'audienceBlocks.unblockedAt',
  },
}));

vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    id: 'creatorProfiles.id',
    usernameNormalized: 'creatorProfiles.usernameNormalized',
  },
}));

vi.mock('@/lib/redis', () => ({
  getRedis: mocks.getRedis,
}));

import {
  checkProfileVisitorBlocked,
  getAudienceBlockIpFromHeaders,
  invalidateProfileAudienceBlockCache,
  mapAudienceBlockPipelineResults,
  markProfileHasAudienceBlocks,
  markProfileHasNoAudienceBlocks,
} from '@/lib/audience/public-profile-block';

function mockAudienceBlockRows(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn(() => ({ limit }));
  const innerJoin = vi.fn(() => ({ where }));
  const from = vi.fn(() => ({ innerJoin, where }));
  mocks.select.mockReturnValue({ from });

  return { from, innerJoin, where, limit };
}

function mockProfileHasBlocksRows(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn(() => ({ limit }));
  const from = vi.fn(() => ({ where }));
  mocks.select.mockReturnValueOnce({ from });

  return { from, where, limit };
}

describe('public profile audience block helper', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalSmoke = process.env.PUBLIC_NOAUTH_SMOKE;
  const originalE2E = process.env.NEXT_PUBLIC_E2E_MODE;
  const originalTestAuthBypass = process.env.E2E_USE_TEST_AUTH_BYPASS;
  const originalVercelEnv = process.env.VERCEL_ENV;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.getRedis.mockReturnValue(null);
    // Default: withTimeout passes the promise through unchanged so existing
    // tests continue to work without being aware of the timeout wrapper.
    mocks.withTimeout.mockImplementation(
      (promise: Promise<unknown>) => promise
    );
    // Reset select to a clean no-op so persistent mockImplementation from a
    // prior test (e.g. "fails open when the DB query throws") does not bleed
    // into subsequent tests.
    mocks.select.mockReset();
    process.env.NODE_ENV = originalNodeEnv;
    if (originalSmoke === undefined) {
      delete process.env.PUBLIC_NOAUTH_SMOKE;
    } else {
      process.env.PUBLIC_NOAUTH_SMOKE = originalSmoke;
    }
    if (originalE2E === undefined) {
      delete process.env.NEXT_PUBLIC_E2E_MODE;
    } else {
      process.env.NEXT_PUBLIC_E2E_MODE = originalE2E;
    }
    if (originalTestAuthBypass === undefined) {
      delete process.env.E2E_USE_TEST_AUTH_BYPASS;
    } else {
      process.env.E2E_USE_TEST_AUTH_BYPASS = originalTestAuthBypass;
    }
    if (originalVercelEnv === undefined) {
      delete process.env.VERCEL_ENV;
    } else {
      process.env.VERCEL_ENV = originalVercelEnv;
    }
    await invalidateProfileAudienceBlockCache('tim');
    await invalidateProfileAudienceBlockCache('timwhite');
  });

  it('extracts the client IP with the same priority as audience tracking', () => {
    expect(
      getAudienceBlockIpFromHeaders(
        new Headers({
          'x-vercel-forwarded-for': '1.1.1.1',
          'cf-connecting-ip': '6.6.6.6',
          'x-real-ip': '2.2.2.2',
          'x-forwarded-for': '3.3.3.3, 4.4.4.4',
          'true-client-ip': '5.5.5.5',
        })
      )
    ).toBe('1.1.1.1');

    expect(
      getAudienceBlockIpFromHeaders(
        new Headers({
          'x-forwarded-for': '3.3.3.3, 4.4.4.4',
          'true-client-ip': '5.5.5.5',
        })
      )
    ).toBe('3.3.3.3');

    expect(getAudienceBlockIpFromHeaders(new Headers())).toBeNull();
  });

  it('skips DB work in test mode', async () => {
    process.env.NODE_ENV = 'test';

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);

    expect(mocks.createFingerprintEdge).not.toHaveBeenCalled();
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it('skips DB work in public no-auth smoke mode', async () => {
    process.env.NODE_ENV = 'production';
    process.env.PUBLIC_NOAUTH_SMOKE = '1';

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);

    expect(mocks.createFingerprintEdge).not.toHaveBeenCalled();
    expect(mocks.select).not.toHaveBeenCalled();
  });

  it('fails open without Postgres when the lookup is aborted during Redis', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const controller = new AbortController();
    mocks.getRedis.mockImplementation((options?: { signal?: AbortSignal }) => ({
      get: () =>
        new Promise((_resolve, reject) => {
          const signal = options?.signal;
          if (signal) {
            addAbortListener(signal, () => reject(signal.reason));
          }
        }),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    }));

    const pending = checkProfileVisitorBlocked(
      'tim',
      '1.2.3.4',
      'Mozilla',
      controller.signal
    );
    setTimeout(() => controller.abort(), 20);

    await expect(pending).resolves.toBe(false);
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.createFingerprintEdge).not.toHaveBeenCalled();
  });

  it('keeps audience-block telemetry enabled in Vercel preview even when E2E bypass is set', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.PUBLIC_NOAUTH_SMOKE;
    process.env.VERCEL_ENV = 'preview';
    process.env.E2E_USE_TEST_AUTH_BYPASS = '1';
    const redis = {
      get: vi.fn().mockResolvedValue(true),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    };
    mocks.getRedis.mockReturnValue(redis);

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);

    await vi.waitFor(() => {
      expect(mocks.addBreadcrumb).toHaveBeenCalledWith(
        expect.objectContaining({
          category: 'audience-block',
          message: 'Cache hit',
        })
      );
    });
  });

  it.each(['TimWhite', 'TIMWHITE', 'timwhite'])(
    'returns true when the joined block query finds a row for %s',
    async username => {
      process.env.NODE_ENV = 'production';
      mocks.createFingerprintEdge.mockResolvedValue('fingerprint-1');
      mockProfileHasBlocksRows([{ profileId: 'profile-1' }]);
      mockAudienceBlockRows([{ blockId: 'block-1' }]);

      await expect(
        checkProfileVisitorBlocked(username, '1.2.3.4', 'Mozilla')
      ).resolves.toBe(true);

      expect(mocks.createFingerprintEdge).toHaveBeenCalledWith(
        '1.2.3.4',
        'Mozilla'
      );
      expect(
        mocks.eq.mock.calls.filter(
          ([column]) => column === 'creatorProfiles.usernameNormalized'
        )
      ).toEqual([
        ['creatorProfiles.usernameNormalized', 'timwhite'],
        ['creatorProfiles.usernameNormalized', 'timwhite'],
      ]);
      expect(mocks.eq).toHaveBeenCalledWith(
        'audienceBlocks.fingerprint',
        'fingerprint-1'
      );
    }
  );

  it('caches unknown or unblocked profiles and skips repeat DB work', async () => {
    process.env.NODE_ENV = 'production';
    mocks.select.mockImplementation(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn().mockResolvedValue([]),
        })),
      })),
    }));

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);
    const callsAfterFirst = mocks.select.mock.calls.length;
    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);

    expect(mocks.select.mock.calls.length).toBe(callsAfterFirst);
    expect(mocks.createFingerprintEdge).not.toHaveBeenCalled();
  });

  it('collapses concurrent cold profile-state probes into one DB read', async () => {
    process.env.NODE_ENV = 'production';
    let releaseProfileProbe: (() => void) | undefined;
    const profileRows = new Promise<unknown[]>(resolve => {
      releaseProfileProbe = () => resolve([]);
    });
    mocks.select.mockImplementation(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => profileRows),
        })),
      })),
    }));

    const first = checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla');
    const second = checkProfileVisitorBlocked('tim', '5.6.7.8', 'Safari');

    await vi.waitFor(() => expect(mocks.select).toHaveBeenCalledTimes(2));
    releaseProfileProbe?.();

    await expect(Promise.all([first, second])).resolves.toEqual([false, false]);
    // One outer profile query plus its EXISTS subquery, not one pair per visit.
    expect(mocks.select).toHaveBeenCalledTimes(2);
  });

  it('does not let an older cold probe overwrite a concurrent block', async () => {
    process.env.NODE_ENV = 'production';
    mocks.createFingerprintEdge.mockResolvedValue('fingerprint-1');
    let releaseProfileProbe: (() => void) | undefined;
    const profileRows = new Promise<unknown[]>(resolve => {
      releaseProfileProbe = () => resolve([]);
    });
    mocks.select.mockImplementation(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() => profileRows),
        })),
      })),
    }));

    const staleCheck = checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla');
    await vi.waitFor(() => expect(mocks.select).toHaveBeenCalledTimes(2));

    await markProfileHasAudienceBlocks('tim', 'fingerprint-1');
    releaseProfileProbe?.();
    await expect(staleCheck).resolves.toBe(false);

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(true);
    expect(mocks.select).toHaveBeenCalledTimes(2);
  });

  it('uses the has-blocks flag to skip the existence probe on repeat hits', async () => {
    process.env.NODE_ENV = 'production';
    mocks.createFingerprintEdge.mockResolvedValue('fingerprint-1');
    mockProfileHasBlocksRows([{ profileId: 'profile-1' }]);
    mockAudienceBlockRows([]);
    mockAudienceBlockRows([]);

    await expect(
      checkProfileVisitorBlocked('timwhite', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);
    const callsAfterFirst = mocks.select.mock.calls.length;
    await expect(
      checkProfileVisitorBlocked('timwhite', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);

    expect(mocks.select.mock.calls.length - callsAfterFirst).toBe(0);
    expect(mocks.createFingerprintEdge).toHaveBeenCalledTimes(2);
  });

  it('lets a has-blocks flag win over a stale negative flag', async () => {
    process.env.NODE_ENV = 'production';
    mocks.createFingerprintEdge.mockResolvedValue('fingerprint-1');
    const redis = {
      get: vi.fn(async (cacheKey: string) => {
        if (cacheKey.includes(':visitor:')) return null;
        return true;
      }),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    };
    mocks.getRedis.mockReturnValue(redis);
    mockAudienceBlockRows([{ blockId: 'block-1' }]);

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(true);

    // The existence probe is skipped: only the exact fingerprint JOIN runs.
    expect(mocks.select).toHaveBeenCalledTimes(1);
  });

  it('awaits and reuses the exact blocked-visitor cache decision', async () => {
    process.env.NODE_ENV = 'production';
    mocks.createFingerprintEdge.mockResolvedValue('fingerprint-1');
    let releaseVisitorWrite: (() => void) | undefined;
    const visitorWrite = new Promise<void>(resolve => {
      releaseVisitorWrite = resolve;
    });
    const redis = {
      get: vi.fn().mockResolvedValue(null),
      set: vi.fn(async (cacheKey: string) => {
        if (cacheKey.includes(':visitor:')) await visitorWrite;
      }),
      del: vi.fn().mockResolvedValue(undefined),
    };
    mocks.getRedis.mockReturnValue(redis);

    let mutationSettled = false;
    const mutation = markProfileHasAudienceBlocks('tim', 'fingerprint-1').then(
      () => {
        mutationSettled = true;
      }
    );
    await Promise.resolve();
    expect(mutationSettled).toBe(false);

    releaseVisitorWrite?.();
    await mutation;
    expect(mutationSettled).toBe(true);

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(true);
    expect(mocks.select).not.toHaveBeenCalled();
    expect(redis.set).toHaveBeenCalledWith(
      'proxy:audience-block:visitor:tim:fingerprint-1',
      'blocked',
      { ex: 60 }
    );
  });

  it('never emits a visitor fingerprint in cache failure telemetry', async () => {
    process.env.NODE_ENV = 'production';
    mocks.createFingerprintEdge.mockResolvedValue('private-fingerprint');
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const redis = {
      get: vi.fn(async (cacheKey: string) => {
        if (cacheKey.includes(':visitor:')) throw new Error('redis offline');
        return true;
      }),
      set: vi.fn().mockResolvedValue(undefined),
      del: vi.fn().mockResolvedValue(undefined),
    };
    mocks.getRedis.mockReturnValue(redis);
    mockAudienceBlockRows([]);

    try {
      await expect(
        checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
      ).resolves.toBe(false);

      expect(warning).toHaveBeenCalledWith(
        '[audience-block] Redis visitor cache read failed',
        expect.objectContaining({ cacheKey: 'visitor:tim' })
      );
      expect(JSON.stringify(warning.mock.calls)).not.toContain(
        'private-fingerprint'
      );
    } finally {
      warning.mockRestore();
    }
  });

  it('does not emit audience-block warnings for Redis quota exhaustion', async () => {
    process.env.NODE_ENV = 'production';
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.getRedis.mockReturnValue({
      get: vi.fn(async () => {
        throw new Error('ERR max requests limit exceeded. Limit: 500000');
      }),
      set: vi.fn(),
      del: vi.fn(),
    });
    mockAudienceBlockRows([]);

    try {
      await expect(
        checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
      ).resolves.toBe(false);
      expect(warning).not.toHaveBeenCalled();
    } finally {
      warning.mockRestore();
    }
  });

  it('marks profiles with no active blocks as negative-cache safe', async () => {
    process.env.NODE_ENV = 'production';
    await markProfileHasNoAudienceBlocks('tim');

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);

    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.createFingerprintEdge).not.toHaveBeenCalled();
  });

  it('invalidates negative cache when a profile gains active blocks', async () => {
    process.env.NODE_ENV = 'production';
    mocks.select.mockImplementation(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn().mockResolvedValue([]),
        })),
      })),
    }));
    await checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla');

    mocks.createFingerprintEdge.mockResolvedValue('fingerprint-1');
    await markProfileHasAudienceBlocks('tim');
    mockAudienceBlockRows([{ blockId: 'block-1' }]);

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(true);
  });

  it('preserves the Upstash client request receiver for pipeline reads', async () => {
    (process.env as { NODE_ENV: string }).NODE_ENV = 'production';
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.createFingerprintEdge.mockResolvedValue('fingerprint-1');
    mockAudienceBlockRows([]);

    class ReceiverBoundUpstashClient {
      headers = { authorization: 'Bearer test' };

      async request(opts: {
        readonly path: readonly string[];
        readonly body: readonly unknown[];
      }) {
        // Production HttpClient reads `this.headers`. An unbound extract of
        // `client.request` throws TypeError and fail-opens with a warning.
        const authorization = this.headers.authorization;
        if (!authorization) {
          throw new TypeError(
            "Cannot read properties of undefined (reading 'headers')"
          );
        }
        const command = Array.isArray(opts.body[0]) ? opts.body[0] : [];
        const key = String(command[1] ?? '');
        if (key.includes(':has:')) {
          return [{ result: true }];
        }
        return [{ result: null }];
      }
    }

    const redis = {
      pipeline() {
        const commands: Array<{ command: unknown[] }> = [];
        const pipeline = {
          commands,
          get(key: string) {
            commands.push({ command: ['GET', key] });
            return pipeline;
          },
          set(key: string, value: unknown) {
            commands.push({ command: ['SET', key, value] });
            return pipeline;
          },
          del(key: string) {
            commands.push({ command: ['DEL', key] });
            return pipeline;
          },
          client: new ReceiverBoundUpstashClient(),
        };
        return pipeline;
      },
    };
    mocks.getRedis.mockReturnValue(redis);

    try {
      await expect(
        checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
      ).resolves.toBe(false);

      expect(warning).not.toHaveBeenCalled();
      // Pipeline GET for :has: returned true, so the existence probe is
      // skipped and only the fingerprint JOIN runs.
      expect(mocks.select).toHaveBeenCalledTimes(1);
    } finally {
      warning.mockRestore();
    }
  });

  it('fail-opens when the Redis pipeline payload is not an array', async () => {
    process.env.NODE_ENV = 'production';
    expect(() =>
      mapAudienceBlockPipelineResults({ error: 'max requests limit' })
    ).not.toThrow();
    expect(
      mapAudienceBlockPipelineResults({ error: 'max requests limit' })
    ).toEqual([]);

    const redis = {
      pipeline() {
        const commands: Array<{ command: unknown[] }> = [];
        const pipeline = {
          commands,
          get(key: string) {
            commands.push({ command: ['GET', key] });
            return pipeline;
          },
          set(key: string, value: unknown) {
            commands.push({ command: ['SET', key, value] });
            return pipeline;
          },
          del(key: string) {
            commands.push({ command: ['DEL', key] });
            return pipeline;
          },
          client: {
            request: async () => ({ error: 'max requests limit' }),
          },
          exec: async () => ({ error: 'max requests limit' }),
        };
        return pipeline;
      },
    };
    mocks.getRedis.mockReturnValue(redis);
    mocks.select.mockImplementation(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn().mockResolvedValue([]),
        })),
      })),
    }));

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);
  });

  it('fails open when the DB query throws', async () => {
    process.env.NODE_ENV = 'production';
    mocks.createFingerprintEdge.mockResolvedValue('fingerprint-1');
    mocks.select.mockImplementation(() => {
      throw new Error('db unavailable');
    });

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);
  });

  it('fails open after DB query timeout', async () => {
    process.env.NODE_ENV = 'production';
    // profileHasActiveBlocks builds the query promise first (db.select chain),
    // then passes it to withTimeout. We need select to return a valid chain for
    // BOTH the outer select and the inner exists-subquery select so the
    // queryPromise is fully constructed. Only then does withTimeout get called.
    // withTimeout rejecting with QueryTimeoutError simulates a Neon cold-start
    // timeout. This also validates the `return await` fix: without it, the
    // rejected promise escapes the local try/catch in checkProfileVisitorBlocked
    // and the caller would see an unhandled rejection instead of `false`.
    const { QueryTimeoutError } = await import('@/lib/db/query-timeout');
    // Outer select chain (profileId row)
    mockProfileHasBlocksRows([]);
    // Inner exists-subquery select chain (audienceBlocks.id row) — needs to
    // produce a chainable object even though we never await its result.
    const innerLimit = vi.fn().mockResolvedValue([]);
    const innerWhere = vi.fn(() => ({ limit: innerLimit }));
    const innerFrom = vi.fn(() => ({ where: innerWhere }));
    mocks.select.mockReturnValueOnce({ from: innerFrom });

    mocks.withTimeout.mockRejectedValueOnce(
      new QueryTimeoutError(
        '[audience-block] profileHasActiveBlocks timed out after 3000ms'
      )
    );

    await expect(
      checkProfileVisitorBlocked('tim', '1.2.3.4', 'Mozilla')
    ).resolves.toBe(false);

    // withTimeout must have been reached — both select chains were constructed
    // and the timeout wrapper was invoked before the rejection.
    expect(mocks.withTimeout).toHaveBeenCalledTimes(1);
  });
});
