import { describe, expect, it } from 'vitest';
import {
  callTestAccountLease,
  leaseRequestBody,
} from './test-account-lease-client';

function fakeFetch(status: number, body: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: URL | string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('test-account lease client', () => {
  it('posts create with the cron bearer to the lease route', async () => {
    const { impl, calls } = fakeFetch(201, { ok: true, leaseId: 'x' });
    const result = await callTestAccountLease({
      action: 'create',
      origin: 'https://jov.ie',
      secret: 's3cret',
      body: { owner: 'summer', runId: 'r1' },
      fetchImpl: impl,
    });
    expect(result).toEqual({ ok: true, leaseId: 'x' });
    expect(calls[0]!.url).toBe('https://jov.ie/api/internal/test-accounts');
    expect(
      (calls[0]!.init.headers as Record<string, string>).authorization
    ).toBe('Bearer s3cret');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      owner: 'summer',
      runId: 'r1',
    });
  });

  it('posts release to the release route', async () => {
    const { impl, calls } = fakeFetch(200, { ok: true });
    await callTestAccountLease({
      action: 'release',
      origin: 'https://jov.ie',
      secret: 's',
      body: { leaseId: 'l', releaseToken: 't' },
      fetchImpl: impl,
    });
    expect(calls[0]!.url).toBe(
      'https://jov.ie/api/internal/test-accounts/release'
    );
  });

  it('throws with the server reason on failure, or the text when not JSON', async () => {
    const { impl } = fakeFetch(429, { error: 'too_many_open_leases' });
    const base = {
      action: 'create',
      origin: 'https://jov.ie',
      secret: 's',
      body: {},
    };
    await expect(
      callTestAccountLease({ ...base, fetchImpl: impl })
    ).rejects.toThrow('HTTP 429 too_many_open_leases');
    const plain = (async () =>
      new Response('gateway down', { status: 502 })) as unknown as typeof fetch;
    await expect(
      callTestAccountLease({ ...base, fetchImpl: plain })
    ).rejects.toThrow('HTTP 502 gateway down');
  });

  it('refuses without a secret, an unknown action or a plain-http origin', async () => {
    const { impl, calls } = fakeFetch(200, {});
    const base = { origin: 'https://jov.ie', body: {}, fetchImpl: impl };
    await expect(
      callTestAccountLease({ ...base, action: 'create', secret: undefined })
    ).rejects.toThrow('CRON_SECRET');
    await expect(
      callTestAccountLease({ ...base, action: 'delete', secret: 's' })
    ).rejects.toThrow('unknown action');
    await expect(
      callTestAccountLease({
        ...base,
        action: 'create',
        secret: 's',
        origin: 'http://jov.ie',
      })
    ).rejects.toThrow('https');
    expect(calls).toHaveLength(0);
  });

  it('builds request bodies from flags', () => {
    expect(
      leaseRequestBody('create', {
        owner: 'summer',
        run: 'r1',
        purpose: 'seed',
        'ttl-hours': '6',
      })
    ).toEqual({ owner: 'summer', runId: 'r1', purpose: 'seed', ttlHours: 6 });
    expect(leaseRequestBody('create', { owner: 'summer', run: 'r1' })).toEqual({
      owner: 'summer',
      runId: 'r1',
    });
    expect(leaseRequestBody('release', { lease: 'l', token: 't' })).toEqual({
      leaseId: 'l',
      releaseToken: 't',
    });
    expect(leaseRequestBody('release', { lease: 'l' }, 'env-token')).toEqual({
      leaseId: 'l',
      releaseToken: 'env-token',
    });
    expect(() => leaseRequestBody('create', { owner: 'x' })).toThrow('--run');
    expect(() =>
      leaseRequestBody('create', { owner: 'x', run: 'r', 'ttl-hours': 'abc' })
    ).toThrow('number');
    expect(() => leaseRequestBody('release', { lease: 'l' })).toThrow('token');
    expect(() => leaseRequestBody('wipe', {})).toThrow('unknown action');
  });
});
