import { describe, expect, it } from 'vitest';
import {
  type OvieOAuthGrantRedis,
  OvieOAuthStorageUnavailableError,
  RedisOvieOAuthGrantStore,
} from './oauth-grant-store';

function fakeRedis() {
  const values = new Map<string, string>();
  const redis: OvieOAuthGrantRedis = {
    async set(key, value, options) {
      if (options.nx && values.has(key)) return null;
      values.set(key, String(value));
      return 'OK';
    },
    async eval<T>(script: string, keys: string[], args: unknown[]) {
      const key = keys[0];
      const current = values.get(key);
      let result: number;
      if (script.includes("redis.call('DEL'")) {
        result = current === String(args[0]) ? 1 : 0;
        if (result === 1) values.delete(key);
      } else if (script.includes('return -1')) {
        if (!current || current === String(args[3])) result = 0;
        else if (current !== String(args[0])) {
          values.set(key, String(args[3]));
          result = -1;
        } else {
          values.set(key, String(args[1]));
          result = 1;
        }
      } else {
        result = current ? 1 : 0;
        if (current) values.set(key, String(args[0]));
      }
      return result as unknown as T;
    },
  };
  return { redis, values };
}

describe('RedisOvieOAuthGrantStore', () => {
  it('persists only a hash and consumes each authorization code once', async () => {
    const { redis, values } = fakeRedis();
    const store = new RedisOvieOAuthGrantStore(redis);
    const code = 'signed-sensitive-authorization-code';
    expect(
      await store.registerAuthorizationCode(code, Date.now() + 60_000)
    ).toBe(true);
    expect([...values.keys()].join()).not.toContain(code);
    await expect(store.consumeAuthorizationCode(code)).resolves.toBe(true);
    await expect(store.consumeAuthorizationCode(code)).resolves.toBe(false);
  });

  it('atomically rotates and revokes a family when a predecessor is reused', async () => {
    const { redis, values } = fakeRedis();
    const store = new RedisOvieOAuthGrantStore(redis);
    const expiresAt = Date.now() + 60_000;
    const familyId = 'raw-family-identifier';
    await expect(
      store.registerRefreshFamily(familyId, 'first', expiresAt)
    ).resolves.toBe(true);
    expect([...values.keys()].join()).not.toContain(familyId);
    await expect(
      store.rotateRefreshFamily(familyId, 'first', 'second', expiresAt)
    ).resolves.toBe('rotated');
    await expect(
      store.rotateRefreshFamily(familyId, 'first', 'attacker', expiresAt)
    ).resolves.toBe('reused');
    await expect(
      store.rotateRefreshFamily(familyId, 'second', 'third', expiresAt)
    ).resolves.toBe('invalid');
  });

  it('fails closed when durable coordination is unavailable', async () => {
    const store = new RedisOvieOAuthGrantStore(null);
    await expect(
      store.registerAuthorizationCode('code', Date.now() + 60_000)
    ).rejects.toBeInstanceOf(OvieOAuthStorageUnavailableError);
  });
});
