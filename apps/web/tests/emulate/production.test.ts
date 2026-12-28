// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { afterEach, expect, it, vi } from 'vitest';
import {
  assertResendTransport,
  emulateOrigin,
  stripeTransport,
} from '@/lib/emulate/origins.server';

afterEach(() => vi.unstubAllEnvs());
it('requires explicit opt-in, exact loopback origins and paired test keys', () => {
  vi.stubEnv('VERCEL', undefined);
  vi.stubEnv('VERCEL_ENV', undefined);
  vi.stubEnv('JOVIE_EMULATE', undefined);
  vi.stubEnv('JOVIE_EMULATE_STRIPE_ORIGIN', 'http://127.0.0.1:4321');
  expect(emulateOrigin('stripe')).toBeUndefined();
  vi.stubEnv('JOVIE_EMULATE', '1');
  expect(stripeTransport('sk_test_emulate_example')).toEqual({
    host: '127.0.0.1',
    port: 4321,
    protocol: 'http',
  });
  expect(() => stripeTransport('sk_test_other')).toThrow();
  vi.stubEnv('RESEND_BASE_URL', 'http://localhost:4321');
  expect(() => assertResendTransport('re_other')).toThrow();
  for (const raw of [
    'http://localhost.example.test',
    'http://127.0.0.1@example.test',
    'https://example.test',
    'http://localhost/path',
    'file://localhost',
  ]) {
    vi.stubEnv('JOVIE_EMULATE_STRIPE_ORIGIN', raw);
    expect(() => emulateOrigin('stripe')).toThrow();
  }
});

// Compile the real Node boot entry and its guard. Leave unrelated startup
// imports external so a failure later in boot cannot satisfy this assertion.
it('rejects each leaked setting during production SSR startup, even in CI', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jovie-boot-'));
  try {
    const guard = '@/lib/emulate/origins.server';
    await build({
      mode: 'production',
      configFile: false,
      logLevel: 'error',
      envFile: false,
      define: {
        'process.env.NODE_ENV': '"production"',
        'process.env.NEXT_RUNTIME': '"nodejs"',
      },
      resolve: {
        alias: {
          [guard]: resolve('lib/emulate/origins.server.ts'),
          'server-only': resolve('node_modules/server-only/empty.js'),
        },
      },
      build: {
        ssr: resolve('instrumentation.ts'),
        outDir: dir,
        minify: true,
        rollupOptions: {
          external: source =>
            source !== guard &&
            (source.startsWith('@/') ||
              source.startsWith('./') ||
              source.startsWith('@sentry/')),
          output: {
            entryFileNames: 'boot.mjs',
            chunkFileNames: '[name]-[hash].mjs',
          },
        },
      },
    });
    const { register } = await import(
      /* @vite-ignore */ pathToFileURL(join(dir, 'boot.mjs')).href
    );
    for (const [host, value] of [
      ['NODE_ENV', 'production'],
      ['VERCEL', '0'],
      ['VERCEL_ENV', 'preview'],
      ['VERCEL_ENV', 'production'],
      ['VERCEL_TARGET_ENV', 'staging'],
    ]) {
      for (const [key, setting] of Object.entries({
        JOVIE_EMULATE: '0',
        RESEND_BASE_URL: 'http://localhost:3001',
        STRIPE_SECRET_KEY: 'sk_test_emulate_example',
        STRIPE_WEBHOOK_SECRET: 'whsec_emulate_example',
        RESEND_API_KEY: 're_emulate_example',
        AUTH_GOOGLE_CLIENT_SECRET: 'emulate_example',
      })) {
        vi.stubEnv(host, value);
        vi.stubEnv(key, setting);
        vi.stubEnv('CI', 'true');
        await expect(register()).rejects.toThrow(
          'Emulator configuration is forbidden'
        );
        vi.unstubAllEnvs();
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
