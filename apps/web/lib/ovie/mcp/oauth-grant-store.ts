import { createHash } from 'node:crypto';

const CODE_ACTIVE = 'active';
const FAMILY_REVOKED = 'revoked';
const KEY_PREFIX = 'ovie:mcp:oauth:v1';

const CONSUME_CODE_SCRIPT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then
  return 0
end
redis.call('DEL', KEYS[1])
return 1
`;

const ROTATE_REFRESH_FAMILY_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if not current or current == ARGV[4] then
  return 0
end
if current ~= ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[4], 'EX', ARGV[3])
  return -1
end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1
`;

const REVOKE_REFRESH_FAMILY_SCRIPT = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  return 0
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return 1
`;

export type OvieRefreshRotation = 'rotated' | 'reused' | 'invalid';

export type OvieOAuthGrantStore = {
  registerAuthorizationCode(code: string, expiresAt: number): Promise<boolean>;
  consumeAuthorizationCode(code: string): Promise<boolean>;
  registerRefreshFamily(
    familyId: string,
    currentJti: string,
    expiresAt: number
  ): Promise<boolean>;
  rotateRefreshFamily(
    familyId: string,
    expectedJti: string,
    nextJti: string,
    expiresAt: number
  ): Promise<OvieRefreshRotation>;
  revokeRefreshFamily(familyId: string, expiresAt: number): Promise<boolean>;
};

export type OvieOAuthGrantRedis = {
  set(
    key: string,
    value: unknown,
    options: { ex: number; nx: true }
  ): Promise<'OK' | null>;
  eval<T = unknown>(
    script: string,
    keys: string[],
    args: unknown[]
  ): Promise<T>;
};

export class OvieOAuthStorageUnavailableError extends Error {
  override readonly name = 'OvieOAuthStorageUnavailableError';

  constructor(cause?: unknown) {
    super('OAuth grant storage is unavailable', { cause });
  }
}

function grantKey(kind: 'code' | 'family', value: string): string {
  const digest = createHash('sha256').update(value).digest('base64url');
  return `${KEY_PREFIX}:${kind}:${digest}`;
}

function ttlSeconds(expiresAt: number): number {
  return Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
}

/** Cross-instance, fail-closed OAuth replay state backed by Redis. */
export class RedisOvieOAuthGrantStore implements OvieOAuthGrantStore {
  constructor(private readonly redis: OvieOAuthGrantRedis | null) {}

  async registerAuthorizationCode(
    code: string,
    expiresAt: number
  ): Promise<boolean> {
    const result = await this.command(redis =>
      redis.set(grantKey('code', code), CODE_ACTIVE, {
        ex: ttlSeconds(expiresAt),
        nx: true,
      })
    );
    return result === 'OK';
  }

  async consumeAuthorizationCode(code: string): Promise<boolean> {
    const result = await this.command(redis =>
      redis.eval<number>(
        CONSUME_CODE_SCRIPT,
        [grantKey('code', code)],
        [CODE_ACTIVE]
      )
    );
    return result === 1;
  }

  async registerRefreshFamily(
    familyId: string,
    currentJti: string,
    expiresAt: number
  ): Promise<boolean> {
    const result = await this.command(redis =>
      redis.set(grantKey('family', familyId), currentJti, {
        ex: ttlSeconds(expiresAt),
        nx: true,
      })
    );
    return result === 'OK';
  }

  async rotateRefreshFamily(
    familyId: string,
    expectedJti: string,
    nextJti: string,
    expiresAt: number
  ): Promise<OvieRefreshRotation> {
    const result = await this.command(redis =>
      redis.eval<number>(
        ROTATE_REFRESH_FAMILY_SCRIPT,
        [grantKey('family', familyId)],
        [expectedJti, nextJti, String(ttlSeconds(expiresAt)), FAMILY_REVOKED]
      )
    );
    if (result === 1) return 'rotated';
    if (result === -1) return 'reused';
    return 'invalid';
  }

  async revokeRefreshFamily(
    familyId: string,
    expiresAt: number
  ): Promise<boolean> {
    const result = await this.command(redis =>
      redis.eval<number>(
        REVOKE_REFRESH_FAMILY_SCRIPT,
        [grantKey('family', familyId)],
        [FAMILY_REVOKED, String(ttlSeconds(expiresAt))]
      )
    );
    return result === 1;
  }

  private async command<T>(
    run: (redis: OvieOAuthGrantRedis) => Promise<T>
  ): Promise<T> {
    if (!this.redis) throw new OvieOAuthStorageUnavailableError();
    try {
      return await run(this.redis);
    } catch (error) {
      throw new OvieOAuthStorageUnavailableError(error);
    }
  }
}

/** Shared-state test double; production callers use RedisOvieOAuthGrantStore. */
export class MemoryOvieOAuthGrantStore implements OvieOAuthGrantStore {
  private readonly codes = new Map<string, number>();
  private readonly families = new Map<
    string,
    { currentJti: string; expiresAt: number; revoked: boolean }
  >();

  async registerAuthorizationCode(
    code: string,
    expiresAt: number
  ): Promise<boolean> {
    this.purgeCode(code);
    if (this.codes.has(code)) return false;
    this.codes.set(code, expiresAt);
    return true;
  }

  async consumeAuthorizationCode(code: string): Promise<boolean> {
    this.purgeCode(code);
    if (!this.codes.has(code)) return false;
    this.codes.delete(code);
    return true;
  }

  async registerRefreshFamily(
    familyId: string,
    currentJti: string,
    expiresAt: number
  ): Promise<boolean> {
    this.purgeFamily(familyId);
    if (this.families.has(familyId)) return false;
    this.families.set(familyId, {
      currentJti,
      expiresAt,
      revoked: false,
    });
    return true;
  }

  async rotateRefreshFamily(
    familyId: string,
    expectedJti: string,
    nextJti: string,
    expiresAt: number
  ): Promise<OvieRefreshRotation> {
    this.purgeFamily(familyId);
    const family = this.families.get(familyId);
    if (!family || family.revoked) return 'invalid';
    if (family.currentJti !== expectedJti) {
      this.families.set(familyId, { ...family, expiresAt, revoked: true });
      return 'reused';
    }
    this.families.set(familyId, {
      currentJti: nextJti,
      expiresAt,
      revoked: false,
    });
    return 'rotated';
  }

  async revokeRefreshFamily(
    familyId: string,
    expiresAt: number
  ): Promise<boolean> {
    this.purgeFamily(familyId);
    const family = this.families.get(familyId);
    if (!family) return false;
    this.families.set(familyId, { ...family, expiresAt, revoked: true });
    return true;
  }

  private purgeCode(code: string): void {
    const expiry = this.codes.get(code);
    if (expiry !== undefined && expiry <= Date.now()) this.codes.delete(code);
  }

  private purgeFamily(familyId: string): void {
    const family = this.families.get(familyId);
    if (family && family.expiresAt <= Date.now()) {
      this.families.delete(familyId);
    }
  }
}
