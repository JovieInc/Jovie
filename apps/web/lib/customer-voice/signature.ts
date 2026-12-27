import { createHmac } from 'node:crypto';

const SIGNATURE_HEADER = 'x-jovie-customer-voice-signature';
const SIGNATURE_DOMAIN = 'jovie.customer-voice/v1';

export function customerVoiceSignatureHeaders(
  body: string,
  key = process.env.SUMMER_CUSTOMER_VOICE_SIGNATURE_SECRET,
  domain = SIGNATURE_DOMAIN
): Record<string, string> {
  const secret = key?.trim();
  // The producer can deploy before the shared key is configured. Summer's
  // signature requirement is enabled only after signed delivery is verified.
  if (!secret || Buffer.byteLength(secret) < 32) return {};

  const digest = createHmac('sha256', secret)
    .update(domain)
    .update('\0')
    .update(body)
    .digest('hex');
  return { [SIGNATURE_HEADER]: 'sha256=' + digest };
}
