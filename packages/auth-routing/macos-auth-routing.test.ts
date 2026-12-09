import { describe, expect, it } from 'vitest';
import {
  buildMacosAuthCompleteUrl,
  buildNativeExchangeCodeRecord,
  buildNativeHandbackBouncePath,
  createAuthStateRecord,
  isAllowlistedNativeHandbackUrl,
  isValidNativeAttempt,
  resolveAuthCallback,
  validateNativeExchange,
} from './index';

describe('Mac native auth routing', () => {
  it('binds the Mac handback to its own client, callback and PKCE attempt', () => {
    const nativeAttempt = 'a'.repeat(43);
    const mac = {
      client: 'macos' as const,
      intent: 'sign_in' as const,
      returnTo: '/app/ov',
      state: 'state',
      codeChallenge: 'challenge',
      nativeAttempt,
      now: 1000,
    };
    expect(() =>
      createAuthStateRecord({ ...mac, nativeAttempt: undefined })
    ).toThrow('Invalid native_attempt');
    expect(isValidNativeAttempt('ios', undefined)).toBe(true);
    const stateRecord = createAuthStateRecord(mac);
    expect(() =>
      resolveAuthCallback({
        stateRecord,
        exchangeCode: 'code',
        requestedClient: 'ios',
      })
    ).toThrow('Auth wrong surface prevented');
    const callback = resolveAuthCallback({ stateRecord, exchangeCode: 'code' });
    expect(callback.client).toBe('macos');
    expect(callback.redirectUrl).toBe(
      buildMacosAuthCompleteUrl({ code: 'code', state: 'state', nativeAttempt })
    );
    expect(new URL(callback.redirectUrl).protocol).toBe('ie.jov.jovie.mac:');
    expect(isAllowlistedNativeHandbackUrl(callback.redirectUrl)).toBe(true);
    expect(
      new URL(
        buildNativeHandbackBouncePath({
          client: 'macos',
          code: 'code',
          state: 'state',
          nativeAttempt,
        }),
        'https://jov.ie'
      ).pathname
    ).toBe('/auth/macos/complete');

    const record = buildNativeExchangeCodeRecord({
      ...mac,
      code: 'code',
      userId: 'user',
    });
    const exchange = {
      record,
      client: 'macos' as const,
      code: 'code',
      state: 'state',
      nativeAttempt,
      codeVerifier: 'verifier',
      now: 1001,
      createCodeChallenge: () => 'challenge',
    };
    expect(validateNativeExchange({ ...exchange, client: 'ios' })).toEqual({
      ok: false,
      reason: 'wrong_client',
    });
    expect(
      validateNativeExchange({ ...exchange, nativeAttempt: 'b'.repeat(43) })
    ).toEqual({ ok: false, reason: 'wrong_attempt' });
    expect(
      validateNativeExchange({
        ...exchange,
        record: { ...record, codeChallenge: null },
      })
    ).toEqual({ ok: false, reason: 'wrong_verifier' });
    expect(
      validateNativeExchange({
        ...exchange,
        record: { ...record, consumedAt: 1001 },
      })
    ).toEqual({ ok: false, reason: 'replayed' });
    expect(validateNativeExchange(exchange).ok).toBe(true);
  });
});
