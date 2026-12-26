import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { startEmulators } from '../../../tests/emulate/kit';

const appUrl = 'http://localhost:3000';
type Provider = 'google' | 'apple';
type Choice = 'allow' | 'link' | 'access_denied' | 'server_error';

function cookies(response: Response) {
  return response.headers
    .getSetCookie()
    .map(value => value.split(';')[0])
    .join('; ');
}

// Better Auth's built-in providers use fixed hosts. Route only those exact
// requests in this isolated test worker. No server or browser-wide proxy.
export async function socialWalk(
  provider: Provider,
  choice: Choice,
  path: string
) {
  const kit = await startEmulators({ services: [provider], appUrl });
  const originalFetch = globalThis.fetch;
  try {
    const base = kit.url(provider);
    const endpoints = new Map([
      ['https://oauth2.googleapis.com/token', '/oauth2/token'],
      ['https://www.googleapis.com/oauth2/v3/certs', '/oauth2/v3/certs'],
      ['https://appleid.apple.com/auth/token', '/auth/token'],
      ['https://appleid.apple.com/auth/keys', '/auth/keys'],
    ]);
    globalThis.fetch = async (input, init) => {
      const endpoint = endpoints.get(
        input instanceof Request ? input.url : String(input)
      );
      if (!endpoint) throw new Error('Unexpected provider endpoint');
      return originalFetch(base + endpoint, { ...init, redirect: 'error' });
    };
    const database = { user: [], session: [], account: [], verification: [] };
    const auth = betterAuth({
      baseURL: appUrl,
      trustedOrigins: ['https://appleid.apple.com'],
      secret: crypto.randomUUID(),
      database: memoryAdapter(database),
      socialProviders: {
        [provider]:
          provider === 'google'
            ? {
                clientId: kit.env.AUTH_GOOGLE_CLIENT_ID,
                clientSecret: kit.env.AUTH_GOOGLE_CLIENT_SECRET,
              }
            : {
                clientId: kit.env.AUTH_APPLE_CLIENT_ID,
                // The Apple emulator registers the service ID and ignores client_secret.
                clientSecret: crypto.randomUUID(),
              },
      },
    });
    const post = (route: string, body: object) =>
      auth.handler(
        new Request(appUrl + '/api/auth/' + route, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: appUrl },
          body: JSON.stringify(body),
        })
      );
    const start = await post('sign-in/social', {
      provider,
      callbackURL: appUrl + '/app',
      errorCallbackURL: appUrl + path,
      disableRedirect: true,
    });
    const consent = new URL((await start.json()).url);
    const expected =
      provider === 'google'
        ? 'https://accounts.google.com/o/oauth2/v2/auth'
        : 'https://appleid.apple.com/auth/authorize';
    if (consent.origin + consent.pathname !== expected)
      throw new Error('Unexpected consent endpoint');
    const picker = await originalFetch(
      base + consent.pathname + consent.search,
      { redirect: 'error' }
    );
    const email = (await picker.text()).match(
      /name="email" value="([^"]+)"/
    )?.[1];
    if (!email) throw new Error('Missing emulator account');
    const params = consent.searchParams;
    const callback = new URL(String(params.get('redirect_uri')));
    const headers = { cookie: cookies(start) };
    let existingId: string | undefined;
    if (choice === 'link') {
      // Seed a verified local account. The provider must link to that exact user.
      const ctx = await auth.$context;
      existingId = (
        await ctx.internalAdapter.createUser(
          { email, emailVerified: true, name: 'Local Artist' },
          { method: 'email-otp' }
        )
      ).id;
    }
    if (choice === 'access_denied' || choice === 'server_error') {
      // 0.15's picker only has Allow. Return the provider error with real state.
      callback.searchParams.set('state', String(params.get('state')));
      callback.searchParams.set('error', choice);
    } else {
      params.set('email', email);
      const response = await originalFetch(
        base + consent.pathname + '/callback',
        { method: 'POST', body: params, redirect: 'manual' }
      );
      if (provider === 'apple') {
        const fields = new URLSearchParams();
        for (const [, name, value] of (await response.text()).matchAll(
          /name="(\w+)" value="([^"]*)"/g
        )) {
          fields.set(
            name,
            value.replaceAll('&quot;', '"').replaceAll('&amp;', '&')
          );
        }
        const redirect = await auth.handler(
          new Request(callback, {
            method: 'POST',
            body: fields,
            headers: { origin: consent.origin, ...headers },
          })
        );
        if (!redirect.headers.has('location'))
          throw new Error('Apple callback did not redirect');
        callback.search = new URL(
          String(redirect.headers.get('location'))
        ).search;
      } else {
        callback.search = new URL(
          String(response.headers.get('location'))
        ).search;
      }
    }
    const result = await auth.handler(new Request(callback, { headers }));
    const session = await auth.api.getSession({
      headers: new Headers({ cookie: cookies(result) }),
    });
    return {
      url: new URL(String(result.headers.get('location')), appUrl),
      session,
      existingId,
      email,
      users: database.user.length,
      accounts: database.account.length,
    };
  } finally {
    globalThis.fetch = originalFetch;
    await kit.close();
  }
}
