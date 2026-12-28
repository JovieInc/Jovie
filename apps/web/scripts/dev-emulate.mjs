import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { startDatabase } from './dev-emulate-db.mjs';

const host = '127.0.0.1';
const require = createRequire(import.meta.url);

export function assertLocal(env) {
  if (
    env.VERCEL !== undefined ||
    env.VERCEL_ENV ||
    env.VERCEL_TARGET_ENV ||
    ['preview', 'staging', 'production'].includes(env.APP_ENV) ||
    (env.NODE_ENV && env.NODE_ENV !== 'development')
  ) {
    throw new Error('dev:emulate is only available in local development');
  }
}

export function localUrl(raw) {
  const url = new URL(raw);
  if (
    url.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    !url.port ||
    url.username ||
    url.password
  ) {
    throw new Error('Expected a loopback emulator');
  }
  return url;
}

export async function launch(startEmulators) {
  assertLocal(process.env);
  const reservation = createServer();
  reservation.listen(0, host);
  await once(reservation, 'listening');
  const address = reservation.address();
  if (!address || typeof address === 'string') {
    reservation.close();
    throw new Error('Expected TCP app port');
  }
  const { port } = address;
  const appUrl = 'http://' + host + ':' + port;
  const services = ['stripe', 'resend', 'google', 'apple', 'ai'];
  let kit;
  let database;
  let child;
  let stopped = false;
  function stop() {
    stopped = true;
    child?.kill('SIGTERM');
  }
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    kit = await startEmulators({ services, appUrl });
    for (const service of services) localUrl(kit.url(service));
    if (
      !kit.env.STRIPE_SECRET_KEY ||
      !kit.env.STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY ||
      !kit.env.STRIPE_WEBHOOK_SECRET ||
      !kit.env.RESEND_API_KEY ||
      !kit.env.AI_GATEWAY_API_KEY ||
      kit.env.JOVIE_EMULATE !== '1'
    ) {
      throw new Error(
        'Expected local Stripe, Resend and AI credentials from the emulator kit'
      );
    }
    // The kit seeds its recurring Pro price from lib/billing/offer/offer.ts.
    if (stopped) return;
    database = await startDatabase();
    if (stopped) return;

    const secret = () => randomBytes(32).toString('base64');
    const env = {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      TMPDIR: process.env.TMPDIR,
      ...kit.env,
      HELICONE_GATEWAY_BASE_URL: new URL('/v4/ai', kit.url('ai')).href,
      RESEND_BASE_URL: localUrl(kit.url('resend')).origin,
      PORT: String(port),
      NODE_ENV: 'development',
      // Static parameter workers do not load the Next adapter themselves.
      NODE_OPTIONS:
        '--import=' + new URL('./dev-emulate-neon.mjs', import.meta.url).href,
      NEXT_ADAPTER_PATH: resolve(import.meta.dirname, 'dev-emulate-neon.mjs'),
      JOVIE_DEV_BRIDGE_PORT: String(database.bridgePort),
      DATABASE_URL: database.url,
      NEXT_PUBLIC_APP_URL: appUrl,
      NEXT_PUBLIC_PROFILE_URL: appUrl,
      BETTER_AUTH_URL: appUrl,
      NEXT_PUBLIC_BETTER_AUTH_URL: appUrl,
      BETTER_AUTH_SECRET: secret(),
      PII_ENCRYPTION_KEY: secret(),
      URL_ENCRYPTION_KEY: secret(),
      NEXT_TELEMETRY_DISABLED: '1',
    };
    console.info(
      'Sign up:',
      appUrl + '/signup',
      '\nSign-up code:',
      new URL('/inbox', kit.url('resend')).href,
      '\nTest artist:',
      appUrl + '/demoartist'
    );
    reservation.close();
    child = spawn(
      process.execPath,
      [
        require.resolve('next/dist/bin/next'),
        'dev',
        '-H',
        host,
        '-p',
        String(port),
      ],
      { env, stdio: 'inherit' }
    );
    const [code] = await once(child, 'exit');
    if (!stopped && code !== 0) throw new Error('Next dev exited unexpectedly');
  } finally {
    if (reservation.listening) reservation.close();
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
    await Promise.all([kit?.close(), database?.close()]);
  }
}

export async function main() {
  assertLocal(process.env);
  process.chdir(resolve(import.meta.dirname, '..'));
  const { tsImport } = await import('tsx/esm/api');
  const { startEmulators } = await tsImport('../tests/emulate/kit.ts', {
    parentURL: import.meta.url,
    tsconfig: resolve('tsconfig.json'),
  });
  await launch(startEmulators);
}
