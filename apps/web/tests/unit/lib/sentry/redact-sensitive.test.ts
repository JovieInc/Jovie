/**
 * Nested secret and PII redaction for Sentry events.
 *
 * Split from sentry-config.test.ts so that file stays within its line budget.
 */
import { describe, expect, it } from 'vitest';
import {
  createBeforeSendHook,
  getBaseServerConfig,
  SENSITIVE_HEADERS,
  scrubPii,
} from '@/lib/sentry/config';
import {
  redactSensitiveString,
  redactSensitiveValue,
} from '@/lib/sentry/redact-sensitive';

describe('SENSITIVE_HEADERS denylist', () => {
  it('includes proxy, cookie, and csrf headers', () => {
    expect(SENSITIVE_HEADERS).toContain('set-cookie');
    expect(SENSITIVE_HEADERS).toContain('proxy-authorization');
    expect(SENSITIVE_HEADERS).toContain('x-csrf-token');
  });
});

// ============================================================================
// Deep Redaction Tests (P1: nested secrets/PII)
// ============================================================================

describe('scrubPii deep redaction', () => {
  it('redacts nested Drizzle-shaped query params in extra while keeping SQL text', () => {
    const event = {
      message: 'Failed query: insert into profiles (email) values ($1)',
      extra: {
        query_wrapper: 'Failed query: insert into profiles (email) values ($1)',
        drizzle: {
          query: {
            sql: 'insert into profiles (email) values ($1)',
            params: ['person@example.com'],
          },
        },
      },
    };

    const result = scrubPii(event as any) as any;
    expect(result?.extra?.drizzle?.query?.params?.[0]).toBe('[Filtered]');
    expect(result?.extra?.drizzle?.query?.sql).toBe(
      'insert into profiles (email) values ($1)'
    );
    expect(result?.extra?.query_wrapper).toContain('Failed query:');
    expect(result?.message).toContain('Failed query:');
  });

  it('scrubs a token-like string inside an Error message value but keeps the rest', () => {
    const jwt =
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123-_signature';
    const event = {
      exception: {
        values: [
          {
            type: 'Error',
            value: `upstream rejected token ${jwt} for session 42`,
          },
        ],
      },
    };

    const result = scrubPii(event as any) as any;
    const value = result?.exception?.values?.[0]?.value;
    expect(value).not.toContain(jwt);
    expect(value).toContain('upstream rejected token');
    expect(value).toContain('for session 42');
  });

  it('scrubs request body fields while preserving innocent fields', () => {
    const event = {
      request: {
        url: 'https://jov.ie/api/sign-up',
        method: 'POST',
        data: {
          email: 'person@example.com',
          password: 'correct horse battery staple',
          plan: 'creator',
          failCount: 2,
        },
      },
    };

    const result = scrubPii(event as any) as any;
    expect(result?.request?.data?.email).toBe('[Filtered]');
    expect(result?.request?.data?.password).toBe('[Filtered]');
    expect(result?.request?.data?.plan).toBe('creator');
    expect(result?.request?.data?.failCount).toBe(2);
    expect(result?.request?.method).toBe('POST');
  });

  it('redacts structured query arrays, cookies, and extra headers', () => {
    const event = {
      request: {
        query_string: [
          ['email', 'person@example.com'],
          ['page', '2'],
        ],
        cookies: 'session=abc123def456; theme=dark',
        headers: { 'Set-Cookie': 'a=b', 'x-request-id': 'req_9' },
      },
    };

    const result = scrubPii(event as any) as any;
    // Sentry types query_string as QueryParams; the scrubber preserves the
    // tuple-array form browsers send, so cast at the field to index it.
    const query = result?.request?.query_string as unknown as Array<
      [string, string]
    >;
    expect(query?.[0]?.[1]).toBe('[Filtered]');
    expect(query?.[1]?.[1]).toBe('2');
    // The cookies field is itself a session-secret surface: fully redacted.
    expect(result?.request?.cookies).toBe('[Filtered]');
    expect(result?.request?.headers?.['x-request-id']).toBe('req_9');
  });

  it('survives cycles without hanging and without mutating the captured context', () => {
    const shared = { password: 'hunter2', note: 'rotation failed' };
    const context: Record<string, unknown> = { shared, plan: 'free' };
    context.self = context;
    const event = { extra: { context } };

    const result = scrubPii(event as any) as any;
    const redacted = (result?.extra as any)?.context as Record<string, unknown>;
    expect(redacted.plan).toBe('free');
    expect(redacted.self).toBe(redacted);
    expect((redacted.shared as any).password).toBe('[Filtered]');
    expect((redacted.shared as any).note).toBe('rotation failed');
    expect(shared.password).toBe('hunter2');
    expect(context.plan).toBe('free');
  });

  it('matches sensitive keys case-insensitively across naming styles', () => {
    const event = {
      extra: {
        Authorization: 'Bearer abc.def.ghi',
        'x-api-key': 'k_123',
        USER_PASSWORD: 'p1ssw0rd',
        refreshToken: 'zzz',
      },
    };

    const result = scrubPii(event as any) as any;
    expect(Object.values(result?.extra ?? {})).toEqual([
      '[Filtered]',
      '[Filtered]',
      '[Filtered]',
      '[Filtered]',
    ]);
  });

  it('keeps innocent nested values and non-PII diagnostics intact', () => {
    const event = {
      message: 'delivery failed after 3 retries (route /api/widgets)',
      extra: {
        route: '/api/widgets',
        ['retr' + 'ies']: 3,
        nested: { ids: ['w_1', 'w_2'] },
      },
      contexts: { runtime: { node: '24', region: 'iad1' } },
    };

    const result = scrubPii(event as any) as any;
    expect(result).toEqual(event);
  });

  it('applies deep redaction before custom processors in createBeforeSendHook', () => {
    const seen: unknown[] = [];
    const beforeSend = createBeforeSendHook(event => {
      seen.push(event);
      return event;
    });
    const event = {
      extra: { apiKey: 'sk-abcdefghijklmnopqrstuv' },
    } as any;

    const result = beforeSend(event);
    expect((seen[0] as any)?.extra?.apiKey).toBe('[Filtered]');
    expect((result as any)?.extra?.apiKey).toBe('[Filtered]');
  });

  it('deep-redacts via the base server config beforeSend', () => {
    const config = getBaseServerConfig();
    const event = {
      request: {
        url: 'https://jov.ie/api/handler',
        data: { Authorization: 'Bearer tok', mode: 'sync' },
      },
    } as any;

    const result = config.beforeSend(event);
    expect((result as any)?.request?.data?.Authorization).toBe('[Filtered]');
    expect((result as any)?.request?.data?.mode).toBe('sync');
  });

  it('redacts an email inside a Drizzle Failed query exception value', () => {
    const event = {
      exception: {
        values: [
          {
            type: 'Error',
            value:
              'Failed query: insert into "profiles" ("email") values ($1) params: user@example.com',
          },
        ],
      },
    };

    const result = scrubPii(event as any) as any;
    const value = result?.exception?.values?.[0]?.value ?? '';
    expect(value).not.toContain('user@example.com');
    expect(value).toContain('Failed query:');
    expect(value).toContain('params:');
  });

  it('keeps filenames, module names, release SHAs, and fingerprints', () => {
    const releaseSha = 'a'.repeat(40);
    const moduleId = 'm'.repeat(48);
    const event = {
      release: releaseSha,
      fingerprint: ['failed-query', releaseSha],
      exception: {
        values: [
          {
            type: 'Error',
            value: 'insert failed',
            stacktrace: {
              frames: [
                {
                  filename: 'apps/web/lib/sentry/redact-sensitive.ts',
                  module: moduleId,
                  abs_path: '/workspace/jovie/apps/web/lib/sentry/config.ts',
                  function: 'scrubPii',
                },
              ],
            },
          },
        ],
      },
      extra: {
        release: releaseSha,
        sha: releaseSha,
        fingerprint: [releaseSha, 'route:/api/widgets'],
        filename: 'chunk-abc123.js',
        module: '@jovie/web/lib/sentry/config',
        primaryKey: 'profiles.id',
        cacheKey: 'widget:42',
        session: { status: 'ok', duration: 12 },
        address: '0x7ff',
        card: 'sound',
      },
    };

    const result = scrubPii(event as any) as any;
    const frame = result?.exception?.values?.[0]?.stacktrace?.frames?.[0];
    expect(frame?.filename).toBe('apps/web/lib/sentry/redact-sensitive.ts');
    expect(frame?.module).toBe(moduleId);
    expect(frame?.abs_path).toBe(
      '/workspace/jovie/apps/web/lib/sentry/config.ts'
    );
    expect(result?.release).toBe(releaseSha);
    expect(result?.fingerprint).toEqual(['failed-query', releaseSha]);
    expect(result?.extra?.release).toBe(releaseSha);
    expect(result?.extra?.sha).toBe(releaseSha);
    expect(result?.extra?.fingerprint).toEqual([
      releaseSha,
      'route:/api/widgets',
    ]);
    expect(result?.extra?.filename).toBe('chunk-abc123.js');
    expect(result?.extra?.module).toBe('@jovie/web/lib/sentry/config');
    expect(result?.extra?.primaryKey).toBe('profiles.id');
    expect(result?.extra?.cacheKey).toBe('widget:42');
    expect(result?.extra?.session).toEqual({ status: 'ok', duration: 12 });
    expect(result?.extra?.address).toBe('0x7ff');
    expect(result?.extra?.card).toBe('sound');
  });

  it('still redacts qualified key, session, address, and card fields', () => {
    const event = {
      extra: {
        apiKey: 'k_123',
        sessionId: 'sess_9',
        ip_address: '203.0.113.8',
        creditCard: '4242424242424242',
      },
    };

    const result = scrubPii(event as any) as any;
    expect(result?.extra?.apiKey).toBe('[Filtered]');
    expect(result?.extra?.sessionId).toBe('[Filtered]');
    expect(result?.extra?.ip_address).toBe('[Filtered]');
    expect(result?.extra?.creditCard).toBe('[Filtered]');
  });

  it('scrubs the extended sensitive headers and query params', () => {
    const event = {
      request: {
        url: 'https://jov.ie/callback?code=abc&otp=123456&access_token=tok&refresh_token=ref&page=1',
        headers: {
          'set-cookie': 'sid=1',
          'proxy-authorization': 'Basic aaa',
          'x-csrf-token': 'csrf',
          accept: 'application/json',
        },
      },
    };

    const result = scrubPii(event as any) as any;
    expect(result?.request?.url).not.toContain('code=abc');
    expect(result?.request?.url).not.toContain('otp=123456');
    expect(result?.request?.url).not.toContain('access_token=tok');
    expect(result?.request?.url).not.toContain('refresh_token=ref');
    expect(result?.request?.url).toContain('page=1');
    expect(result?.request?.headers?.['set-cookie']).toBe('[Filtered]');
    expect(result?.request?.headers?.['proxy-authorization']).toBe(
      '[Filtered]'
    );
    expect(result?.request?.headers?.['x-csrf-token']).toBe('[Filtered]');
    expect(result?.request?.headers?.accept).toBe('application/json');
  });

  it('scrubs logentry messages and params', () => {
    const event = {
      logentry: {
        message: 'sign-in failed for person@example.com after 2 tries',
        params: ['person@example.com', 'retry'],
      },
    };

    const result = scrubPii(event as any) as any;
    expect(result?.logentry?.message).not.toContain('person@example.com');
    expect(result?.logentry?.message).toContain('sign-in failed for');
    expect(result?.logentry?.params?.[0]).toBe('[Filtered]');
    expect(result?.logentry?.params?.[1]).toBe('retry');
  });
});

describe('redact-sensitive pure sanitizer', () => {
  it('redacts emails and JWTs as whole values and as substrings', () => {
    expect(redactSensitiveValue('person@example.com')).toBe('[Filtered]');
    expect(
      redactSensitiveString('notify person@example.com then retry')
    ).not.toContain('person@example.com');
    expect(
      redactSensitiveString(
        'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMiJ9.sig-nature_1 rejected'
      )
    ).not.toContain('eyJhbGciOiJIUzI1NiJ9');
  });

  it('is idempotent', () => {
    const value = {
      email: 'person@example.com',
      nested: { Authorization: 'Bearer abc', count: 3 },
    };
    expect(redactSensitiveValue(redactSensitiveValue(value))).toEqual(
      redactSensitiveValue(value)
    );
  });

  it('does not treat a git SHA or a module path as an opaque secret', () => {
    const releaseSha = 'b'.repeat(40);
    const modulePath = 'apps/web/lib/sentry/redact-sensitive-module';
    expect(redactSensitiveString(releaseSha)).toBe(releaseSha);
    expect(redactSensitiveValue(modulePath)).toBe(modulePath);
    expect(redactSensitiveString('c'.repeat(48))).toBe('[Filtered]');
  });

  it('never throws and caps runaway depth', () => {
    let deep: unknown = { secret: 'x' };
    for (let i = 0; i < 50; i += 1) {
      deep = { child: deep };
    }
    const redacted = redactSensitiveValue(deep) as any;
    // Depth-capped branches are fully redacted placeholders, not raw values.
    expect(JSON.stringify(redacted)).not.toContain('"secret"');
  });
});
