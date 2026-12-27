// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeServerLog } from './server-log';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('runtime log boundary', () => {
  it('never serializes untrusted text, errors, fields, scopes or query values', () => {
    const error = Object.assign(new TypeError('provider detail'), {
      code: 'ECONNRESET',
      query: 'select secret',
      params: ['hello'],
    });
    const write = vi.fn();
    writeServerLog(
      'warn',
      'failed?user=a@b.co',
      {
        error,
        count: 3,
        success: false,
        token: 'bearer_secret',
        reason: 'arbitrary',
        email: 'a@b.co',
        nested: error,
        query: 42,
        stack: error.stack,
      },
      'arbitrary',
      write
    );
    expect(write.mock.calls).toEqual([
      [
        JSON.stringify({
          level: 'warn',
          scope: 'server',
          message: 'Server event',
          errorClass: 'TypeError',
          code: 'ECONNRESET',
          count: 3,
          success: false,
        }) + '\n',
      ],
    ]);
    writeServerLog(
      'error',
      error,
      Object.assign(error, { name: 'a@b.co', code: 'secret' }),
      undefined,
      write
    );
    expect(JSON.parse(write.mock.calls[1][0])).toEqual({
      level: 'error',
      scope: 'server',
      message: 'Server event',
      errorClass: 'Error',
    });
  });
  it('bounds repetitions across changing counts and tolerates a missing stream', () => {
    const write = vi.fn();
    for (let count = 0; count < 100; count++)
      writeServerLog('info', 'ai-receipt', { count }, 'ai', write);
    expect(write).toHaveBeenCalledTimes(10);
    vi.stubGlobal('process', {});
    writeServerLog('error', 'Environment healthcheck failed');
  });
  it.each([true, false])('production server=%s', async server => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'production');
    if (!server) vi.stubGlobal('window', {});
    const { logger } = await import('./logger');
    const spy = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    logger.error(
      'Environment healthcheck failed',
      { critical: 1 },
      'health/env'
    );
    logger.info('ignored');
    expect(spy).toHaveBeenCalledTimes(server ? 1 : 0);
    if (server)
      expect(JSON.parse(String(spy.mock.calls[0]?.[0]))).toEqual({
        level: 'error',
        scope: 'health/env',
        message: 'Environment healthcheck failed',
        critical: 1,
      });
  });
});

it('keeps runtime events off stripped console methods and ad hoc stderr writers', async () => {
  const { readFileSync } = await import('node:fs');
  for (const path of [
    'lib/accounts/test-account-cleanup-run.server',
    'lib/leads/pipeline-logger',
    'lib/synthetic/canary-reset.server',
    'lib/synthetic/passage-token.server',
    'lib/auth/signup-admission',
    'lib/auth/email-otp-sender',
    'lib/ai/receipt',
    'lib/ai/credit-failover',
    'app/api/internal/test-accounts/route',
    'app/api/internal/test-accounts/release/route',
    'app/api/dsp/catalog-scan/route',
    'app/api/dsp/matches/[id]/confirm/route',
    'lib/error-tracking',
    'lib/metrics/crm-network.server',
    'lib/ovie/summer-production-pin',
  ]) {
    const source = readFileSync(`${path}.ts`, 'utf8');
    // Only the existing local development formatter uses console.
    const runtime = source.replace(/function logToConsole\([^]*?\n\}/u, '');
    expect(runtime, path).not.toMatch(
      /^\s*(?:console\.(?:info|warn|log|error)|process\.stderr\.write)\(/mu
    );
    expect(runtime, path).toContain('writeServerLog(');
  }
});
