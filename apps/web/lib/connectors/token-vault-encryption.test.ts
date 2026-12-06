import { randomBytes } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { loadDecryptedToken, storeTokens } from './token-vault';

const { row, update, select } = vi.hoisted(() => {
  const row: Record<string, unknown> = {};
  return {
    row,
    update: vi.fn(() => ({
      set: (patch: Record<string, unknown>) => ({
        where: () => ({
          returning: async () => {
            Object.assign(row, patch);
            return [{ id: 'account-a' }];
          },
        }),
      }),
    })),
    select: vi.fn(() => ({
      from: () => ({ where: () => ({ limit: async () => [row] }) }),
    })),
  };
});

vi.mock('@/lib/db', () => ({ db: { update, select } }));

afterEach(() => vi.unstubAllEnvs());

it('loads refreshed access tokens and retained refresh tokens across a key change', async () => {
  vi.stubEnv(
    'PII_ENCRYPTION_KEYRING',
    JSON.stringify({
      before: randomBytes(32).toString('base64'),
      after: randomBytes(32).toString('base64'),
    })
  );
  vi.stubEnv('PII_ENCRYPTION_ACTIVE_KEY_ID', 'before');

  const expiresAt = new Date('2099-01-01');
  const connectorAccountId = 'account-a';
  await storeTokens({
    connectorAccountId,
    accessToken: 'fixture-access',
    refreshToken: 'fixture-refresh',
    expiresAt,
  });
  const refreshCiphertext = row.encryptedRefreshToken;
  expect(refreshCiphertext).toContain(':before:');
  vi.stubEnv('PII_ENCRYPTION_ACTIVE_KEY_ID', 'after');

  await storeTokens({
    connectorAccountId,
    accessToken: 'new-access',
    expiresAt,
  });
  expect(row.encryptedAccessToken).toContain(':after:');
  expect(row.encryptedRefreshToken).toBe(refreshCiphertext);
  await expect(loadDecryptedToken(connectorAccountId)).resolves.toEqual({
    accessToken: 'new-access',
    refreshToken: 'fixture-refresh',
    expiresAt,
  });

  await expect(loadDecryptedToken('account-b')).resolves.toBeNull();
  row.encryptedAccessToken = refreshCiphertext;
  await expect(loadDecryptedToken(connectorAccountId)).resolves.toBeNull();
});
