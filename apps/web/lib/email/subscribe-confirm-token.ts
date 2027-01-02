import { randomBytes } from 'node:crypto';
import { CONFIRM_HOURS } from './fan-confirmation-policy';
import { signPayload, verifyToken } from './hmac-token';

type Action = 'status' | 'confirm';

// A per-subscription key, never a bearer link, lives in confirmation_token.
// It survives confirmation so repeat taps and read-only receipts still work.
export function newConfirmationKey() {
  return randomBytes(32).toString('hex');
}

export function generateSubscribeConfirmToken(
  id: string,
  artist: string,
  key: string,
  action: Action,
  issuedAt = Date.now()
) {
  const expires = issuedAt + CONFIRM_HOURS * 3600000;
  const signature = signPayload(
    `fan-v2:${artist}:${id}:${action}:${expires}`,
    key
  );
  return `${id}.${signature}`;
}

export function verifySubscribeConfirmToken(
  token: string,
  artist: string,
  key: string,
  action: Action
) {
  if (!/^[a-f0-9]{64}$/.test(key)) return false;
  const [id, body, mac, extra] = token.split('.');
  if (extra !== undefined || !body || !mac || !/^[a-f0-9]{32}$/.test(mac))
    return false;
  const payload = verifyToken(`${body}.${mac}`, key);
  if (!payload || Buffer.from(payload).toString('base64url') !== body)
    return false;
  const expires = Number(payload.split(':').at(-1));
  return (
    expires > Date.now() &&
    payload === `fan-v2:${artist}:${id}:${action}:${expires}`
  );
}
