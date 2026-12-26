import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The SSR/prerender baseURL passed to createAuthClient must be a valid
 * absolute URL even when NEXT_PUBLIC_BETTER_AUTH_URL is host-only, missing,
 * or malformed — a raw parse failure here aborts the whole production build
 * during page-data collection (BetterAuthError on /_not-found).
 */
describe('auth client SSR baseURL hardening', () => {
  const original = process.env.NEXT_PUBLIC_BETTER_AUTH_URL;

  afterEach(() => {
    vi.unstubAllGlobals();
    if (original === undefined) {
      delete process.env.NEXT_PUBLIC_BETTER_AUTH_URL;
    } else {
      process.env.NEXT_PUBLIC_BETTER_AUTH_URL = original;
    }
  });

  async function loadSsrBaseUrl() {
    // Simulate SSR: page-data collection has no window.
    vi.stubGlobal('window', undefined);
    vi.resetModules();
    // capture the options handed to createAuthClient without loading React
    vi.doMock('better-auth/react', () => ({
      createAuthClient: (options: unknown) => options,
    }));
    vi.doMock('@better-auth/oauth-provider/client', () => ({
      oauthProviderClient: () => ({}),
    }));
    vi.doMock('better-auth/client/plugins', () => ({
      emailOTPClient: () => ({}),
      oneTapClient: () => ({}),
    }));
    const mod = await import('@/lib/auth/client');
    return (mod.authClient as { baseURL?: string }).baseURL;
  }

  it('rechecks browser session data on auth entry without changing other requests', async () => {
    await loadSsrBaseUrl();
    const { authClient } = await import('@/lib/auth/client');
    const options = authClient as unknown as {
      fetchOptions: { onRequest: (context: { url: URL }) => void };
    };
    for (const path of ['/signin', '/signup', '/app']) {
      vi.stubGlobal('window', { location: new URL(path, 'https://jov.ie') });
      const session = { url: new URL('https://jov.ie/api/auth/get-session') };
      const otp = { url: new URL('https://jov.ie/api/auth/sign-in/email-otp') };
      options.fetchOptions.onRequest(session);
      options.fetchOptions.onRequest(otp);
      expect(session.url.searchParams.get('disableCookieCache')).toBe(
        path === '/app' ? null : 'true'
      );
      expect(otp.url.search).toBe('');
    }
  });

  it('passes a valid URL for a host-only env value', async () => {
    process.env.NEXT_PUBLIC_BETTER_AUTH_URL = 'staging.jov.ie';
    const baseURL = await loadSsrBaseUrl();
    expect(() => new URL(baseURL as string)).not.toThrow();
    expect(baseURL).toBe('https://staging.jov.ie');
  });

  it('falls back to the canonical origin when the env value is missing', async () => {
    delete process.env.NEXT_PUBLIC_BETTER_AUTH_URL;
    const baseURL = await loadSsrBaseUrl();
    expect(baseURL).toBe('https://jov.ie');
  });

  it('falls back instead of throwing when the env value is unparseable', async () => {
    process.env.NEXT_PUBLIC_BETTER_AUTH_URL = 'ht tp://bad url';
    const baseURL = await loadSsrBaseUrl();
    expect(baseURL).toBe('https://jov.ie');
  });
});
