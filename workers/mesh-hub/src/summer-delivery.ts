import type { project } from './core.ts';

const SIGNATURE_DOMAIN = 'summer.mesh-hub-delivery/v1';

export async function signedSummerDelivery(
  url: string,
  secret: string,
  message: ReturnType<typeof project>,
  now = Date.now()
): Promise<RequestInit> {
  const timestamp = String(Math.floor(now / 1000));
  const method = 'POST';
  const route = new URL(url).pathname;
  const envelope = JSON.stringify([
    SIGNATURE_DOMAIN,
    method,
    route,
    timestamp,
    message.id,
    message.from,
    message.to,
    message.correlationId,
    message.sha256,
    message.refs,
    message.acceptedAt,
  ]);
  // The existing receiver reads the legacy header during the rollout.
  const [signature, legacySignature] = await Promise.all([
    hmac(secret, envelope),
    hmac(secret, `${timestamp}|${message.id}|${message.sha256}`),
  ]);
  return {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Mesh-Timestamp': timestamp,
      'X-Mesh-Id': message.id,
      'X-Mesh-Signature': legacySignature,
      'X-Mesh-Envelope-Signature': signature,
    },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(10_000),
  };
}

async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(text)
  );
  return [...new Uint8Array(signature)]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}
