import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { register } from 'tsx/esm/api';
import { startDatabase } from './dev-emulate-db.mjs';

const host = '127.0.0.1';
const require = createRequire(import.meta.url);

export function assertLocal(env) {
  if (
    env.VERCEL !== undefined ||
    env.VERCEL_ENV ||
    env.VERCEL_TARGET_ENV ||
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

export async function proPrice(kit, offer) {
  const stripe = localUrl(kit.url('stripe'));
  async function create(resource, params) {
    const response = await fetch(new URL('/v1/' + resource, stripe), {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Bearer ' + kit.env.STRIPE_SECRET_KEY },
      body: new URLSearchParams(params),
    });
    if (!response.ok)
      throw new Error(
        'Could not seed Stripe ' + resource + ': ' + response.status
      );
    return response.json();
  }
  const pro = offer.plans.pro;
  const product = await create('products', { name: pro.displayName });
  const price = await create('prices', {
    currency: offer.currency,
    product: product.id,
    unit_amount: String(pro.amountCents),
    'recurring[interval]': pro.interval,
    'recurring[interval_count]': String(pro.intervalCount),
  });
  if (!price.id?.startsWith('price_')) throw new Error('Missing Pro price');
  return price.id;
}

export async function launch(startEmulators, offer) {
  assertLocal(process.env);
  const reservation = createServer();
  reservation.listen(0, host);
  await once(reservation, 'listening');
  const port = reservation.address().port;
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
      !kit.env.RESEND_API_KEY ||
      !kit.env.AI_GATEWAY_API_KEY ||
      kit.env.JOVIE_EMULATE !== '1'
    ) {
      throw new Error(
        'Expected local Stripe, Resend and AI credentials from the emulator kit'
      );
    }
    const price = await proPrice(kit, offer);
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
      STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY: price,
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

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  assertLocal(process.env);
  process.chdir(resolve(import.meta.dirname, '..'));
  register();
  require('tsx/cjs/api').register();
  const { startEmulators } = await import('../tests/emulate/kit.ts');
  const { OFFER } = await import('../lib/billing/offer/offer.ts');
  await launch(startEmulators, OFFER);
}
