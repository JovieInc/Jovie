import { AsyncLocalStorage } from 'node:async_hooks';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { toNodeHandler } from 'better-auth/node';
import { drizzle } from 'drizzle-orm/pglite';
import { request } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import {
  newProdcertUserEmail,
  waitForProductionAuthOtp,
} from '@/lib/synthetic/production-auth-otp';

const preview = vi.hoisted(() => ({ client: null as PGlite | null }));
const requestHeaders = new AsyncLocalStorage<Headers>();
vi.mock('next/headers', () => ({
  headers: async () => requestHeaders.getStore(),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', async () => ({
  applyRlsTransactionUser: (await import('@/lib/db/client/session'))
    .applyRlsTransactionUser,
  get db() {
    if (!preview.client) throw new Error('Local database not ready');
    return drizzle(preview.client);
  },
}));
vi.mock('@neondatabase/serverless', () => ({
  neonConfig: {},
  neon:
    () =>
    async (parts: TemplateStringsArray, ...args: unknown[]) => {
      if (!preview.client) throw new Error('Local database not ready');
      return (await preview.client.sql(parts, ...args)).rows;
    },
}));
vi.mock('@/lib/auth/email-otp-sender', () => ({ sendEmailOtp: vi.fn() }));
vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: vi.fn(),
}));
vi.mock('@/lib/redis', () => ({ getRedis: () => null }));
vi.mock('@/lib/billing/price-lock.server', () => ({
  ensurePriceLockForUserSafely: vi.fn(),
}));

describe('runner-local Golden Path', () => {
  it('walks signup, onboarding and returning sign-in via the product routes', async () => {
    const client = new PGlite();
    preview.client = client;
    const server = createServer();
    try {
      const dir = join(process.cwd(), 'drizzle/migrations');
      const journal = JSON.parse(
        readFileSync(join(dir, 'meta/_journal.json'), 'utf8')
      );
      for (const { tag } of journal.entries) {
        await client.exec(
          readFileSync(join(dir, `${tag}.sql`), 'utf8').replaceAll(
            '--> statement-breakpoint',
            ''
          )
        );
      }
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('No local listener');
      const baseURL = `http://127.0.0.1:${address.port}`;
      vi.stubEnv('BETTER_AUTH_URL', baseURL);
      vi.stubEnv('PORT', String(address.port));
      vi.stubEnv(
        'BETTER_AUTH_SECRET',
        'isolated-local-golden-path-test-fixture'
      );
      vi.stubEnv('BETTER_AUTH_SECRETS', undefined);
      vi.stubEnv('E2E_TEST_MODE', '0');
      const route = await import('@/app/api/auth/[...all]/route');
      const onboarding = await import(
        '@/app/api/onboarding/conversation/route'
      );
      server.on(
        'request',
        toNodeHandler(req =>
          requestHeaders.run(req.headers, async () => {
            if (new URL(req.url).pathname === '/api/onboarding/conversation')
              return onboarding.GET();
            return req.method === 'POST' ? route.POST(req) : route.GET(req);
          })
        )
      );
      const email = newProdcertUserEmail('localpreview');
      let userId: string | undefined;
      for (const phase of ['signup', 'returning']) {
        const browser = await request.newContext({
          baseURL,
          extraHTTPHeaders: { origin: baseURL },
        });
        try {
          const startedAtMs = Date.now();
          const send = await browser.post(
            '/api/auth/email-otp/send-verification-otp',
            { data: { email, type: 'sign-in' } }
          );
          expect(send.status(), `${phase}: send`).toBe(200);
          const otp = await waitForProductionAuthOtp({
            email,
            startedAtMs,
            timeoutMs: 3000,
            environment: {
              DATABASE_URL: 'postgres://127.0.0.1/local',
              BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
            },
          });
          const result = await browser.post('/api/auth/sign-in/email-otp', {
            data: { email, otp },
          });
          expect(result.status(), `${phase}: verify`).toBe(200);
          const response = await browser.get(
            '/api/auth/get-session?disableCookieCache=true'
          );
          expect(response.status()).toBe(200);
          const { user } = await response.json();
          expect(user.email).toBe(email);
          expect(user.emailVerified).toBe(true);
          expect(user.id).toBeTruthy();
          userId ??= user.id;
          expect(user.id).toBe(userId);
          const appUsers = await client.query(
            'SELECT user_status FROM users WHERE better_auth_user_id = $1',
            [userId]
          );
          expect(appUsers.rows).toHaveLength(1);
          const restored = await browser.get('/api/onboarding/conversation');
          expect(restored.status(), `${phase}: onboarding`).toBe(200);
          const state = await restored.json();
          expect(state.identityId).toBe(userId);
          expect(state.messages).toEqual([]);
        } finally {
          await browser.dispose();
        }
      }
    } finally {
      server.close();
      vi.unstubAllEnvs();
      preview.client = null;
      await client.close();
    }
  }, 120_000);
});
