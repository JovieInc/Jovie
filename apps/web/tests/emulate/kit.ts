import { randomUUID } from 'node:crypto';
import { startStripe } from './stripe/server';

export type EmulateService =
  | 'stripe'
  | 'resend'
  | 'google'
  | 'apple'
  | 'slack'
  | 'ai';

export interface EmulatorOptions {
  services: readonly EmulateService[];
  appUrl: string;
  stripe?: { duplicate?: boolean; outOfOrder?: boolean };
}

export interface Emulators {
  env: Record<string, string>;
  url(service: EmulateService): string;
  reset(): Promise<void>;
  close(): Promise<void>;
}

function configuration(app: string, token: string) {
  const google = 'emulate_google_' + token;
  const apple = 'emulate_apple_' + token;
  const secret = 'emulate_secret_' + token;
  const users = [{ email: 'artist@example.test', name: 'Test Artist' }];
  return {
    google: {
      seed: {
        users,
        oauth_clients: [
          {
            name: 'Jovie',
            client_id: google,
            client_secret: secret,
            redirect_uris: [
              '/api/auth/callback/google',
              '/api/connectors/google/callback',
              '/api/connectors/youtube/callback',
            ].map(path => app + path),
          },
        ],
      },
      env: {
        AUTH_GOOGLE_CLIENT_ID: google,
        AUTH_GOOGLE_CLIENT_SECRET: secret,
        GOOGLE_OAUTH_CLIENT_ID: google,
        GOOGLE_OAUTH_CLIENT_SECRET: secret,
      },
    },
    apple: {
      seed: {
        users,
        oauth_clients: [
          {
            client_id: apple,
            team_id: 'EMULATE001',
            name: 'Jovie',
            redirect_uris: [app + '/api/auth/callback/apple'],
          },
        ],
      },
      env: {
        AUTH_APPLE_CLIENT_ID: apple,
        AUTH_APPLE_TEAM_ID: 'EMULATE001',
        AUTH_APPLE_KEY_ID: 'TESTKEY001',
      },
    },
    resend: { seed: {}, env: { RESEND_API_KEY: 're_emulate_' + token } },
    ai: { seed: {}, env: { AI_GATEWAY_API_KEY: secret } },
    slack: { seed: {}, env: {} },
  };
}

export async function startEmulators({
  services,
  appUrl,
  stripe,
}: EmulatorOptions): Promise<Emulators> {
  const app = new URL(appUrl);
  if (
    !['http:', 'https:'].includes(app.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(app.hostname)
  )
    throw new Error('Expected a loopback appUrl');
  const { createEmulator } = await import('emulate');
  const configs = configuration(app.origin, randomUUID());
  const running = new Map<
    EmulateService,
    { url: string; reset(): void; close(): Promise<void> }
  >();
  const env: Record<string, string> = { JOVIE_EMULATE: '1' };
  async function close() {
    await Promise.all([...running.values()].map(server => server.close()));
    running.clear();
  }
  try {
    for (const service of new Set(services)) {
      if (service === 'stripe') {
        const server = await startStripe(app.origin, stripe);
        running.set(service, server);
        Object.assign(env, server.env);
      } else {
        if (!Object.hasOwn(configs, service))
          throw new Error('Unsupported emulator: ' + service);
        const { seed, env: keys } = configs[service];
        const server = await createEmulator({
          service,
          hostname: '127.0.0.1',
          port: 0,
          seed: { [service]: seed },
        });
        running.set(service, server);
        Object.assign(env, keys);
        if (service === 'resend') env.RESEND_BASE_URL = server.url;
        if (service === 'slack')
          env.SLACK_WEBHOOK_URL =
            server.url + '/services/T000000001/B000000001/X000000001';
        if (service === 'ai') env.AI_GATEWAY_BASE_URL = server.url + '/v1';
      }
      if (service !== 'resend')
        env['JOVIE_EMULATE_' + service.toUpperCase() + '_ORIGIN'] =
          url(service);
    }
  } catch (error) {
    await close();
    throw error;
  }
  function url(service: EmulateService) {
    const server = running.get(service);
    if (!server) throw new Error('Emulator is not running: ' + service);
    return server.url;
  }
  return {
    env,
    url,
    async reset() {
      for (const server of running.values()) server.reset();
    },
    close,
  };
}
