import 'server-only';

type Service = 'stripe' | 'resend' | 'google' | 'apple' | 'slack' | 'ai';
const marker = /^(?:(?:sk_test|pk_test|whsec|re|price)_)?emulate_/;

function deployed() {
  const env = process.env;
  return (
    env.VERCEL !== undefined ||
    env.NODE_ENV === 'production' ||
    [env.VERCEL_ENV, env.VERCEL_TARGET_ENV, env.APP_ENV].some(
      value => value && ['preview', 'production', 'staging'].includes(value)
    )
  );
}

export function assertEmulationSafe() {
  const env = process.env;
  if (
    deployed() &&
    Object.entries(env).some(
      ([key, value]) =>
        key === 'JOVIE_EMULATE' ||
        key.startsWith('JOVIE_EMULATE_') ||
        key === 'RESEND_BASE_URL' ||
        marker.test(value ?? '')
    )
  )
    throw new Error('Emulator configuration is forbidden on deployed servers');
  if (env.RESEND_BASE_URL !== undefined && !emulateOrigin('resend'))
    throw new Error('RESEND_BASE_URL requires local emulation');
}

export function emulateOrigin(service: Service): string | undefined {
  if (deployed() || process.env.JOVIE_EMULATE !== '1') return;
  const raw = {
    stripe: process.env.JOVIE_EMULATE_STRIPE_ORIGIN,
    resend: process.env.RESEND_BASE_URL,
    apple: process.env.JOVIE_EMULATE_APPLE_ORIGIN,
    google: process.env.JOVIE_EMULATE_GOOGLE_ORIGIN,
    ai: process.env.JOVIE_EMULATE_AI_ORIGIN,
    slack: process.env.JOVIE_EMULATE_SLACK_ORIGIN,
  }[service];
  if (raw === undefined) return;
  const url = new URL(raw);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
    ![url.origin, url.origin + '/'].includes(raw)
  )
    throw new Error('Expected a loopback emulator origin');
  return url.origin;
}

export function stripeTransport(key: string) {
  assertEmulationSafe();
  const origin = emulateOrigin('stripe');
  if (Boolean(origin) !== marker.test(key))
    throw new Error('Stripe emulator key and origin must match');
  if (!origin) return {};
  const { hostname, port, protocol } = new URL(origin);
  const secure = protocol === 'https:';
  return {
    host: hostname.replace(/[\[\]]/g, ''),
    port: Number(port || (secure ? 443 : 80)),
    protocol: secure ? ('https' as const) : ('http' as const),
  };
}

export function assertResendTransport(key: string) {
  assertEmulationSafe();
  if (Boolean(emulateOrigin('resend')) !== marker.test(key))
    throw new Error('Resend emulator key and origin must match');
}
