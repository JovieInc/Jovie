import { afterEach, describe, expect, it, vi } from 'vitest';
import { getOvieOAuthIssuer, ovieIssuerSecret } from './oauth';

const CHATGPT_CALLBACK = 'https://chatgpt.com/connector/oauth/callback';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Ovie OAuth issuer secret resolution', () => {
  it.each(['production', 'preview'] as const)(
    'fails closed in %s without BETTER_AUTH_SECRET',
    vercelEnv => {
      vi.stubEnv('NODE_ENV', 'test');
      vi.stubEnv('VERCEL_ENV', vercelEnv);
      vi.stubEnv('BETTER_AUTH_SECRET', '');

      expect(() => getOvieOAuthIssuer()).toThrow(
        'BETTER_AUTH_SECRET is required for Ovie OAuth'
      );
    }
  );

  it('fails closed in production outside Vercel when the secret is unset', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', undefined);
    vi.stubEnv('BETTER_AUTH_SECRET', undefined);

    expect(() => getOvieOAuthIssuer()).toThrow(
      'BETTER_AUTH_SECRET is required for Ovie OAuth'
    );
  });

  it('uses configured signing material in deployed environments', () => {
    const secret = 's'.repeat(32);
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('BETTER_AUTH_SECRET', secret);

    expect(ovieIssuerSecret()).toBe(secret);
  });

  it.each(['development', 'test'] as const)(
    'preserves %s OAuth flows with the local fallback',
    nodeEnv => {
      vi.stubEnv('NODE_ENV', nodeEnv);
      vi.stubEnv('VERCEL_ENV', nodeEnv === 'development' ? 'development' : '');
      vi.stubEnv('BETTER_AUTH_SECRET', '');

      const client = getOvieOAuthIssuer().registerClient({
        redirect_uris: [CHATGPT_CALLBACK],
      });
      expect(client.redirect_uris).toEqual([CHATGPT_CALLBACK]);
    }
  );
});
