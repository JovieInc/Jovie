import 'server-only';

import { BASE_URL } from '@/constants/domains';
import { env } from '@/lib/env-server';
import { TELEPROMPTER_TAKE_UPLOAD_COMPLETED_PATH } from './contract';
import { TeleprompterTakeError } from './errors';

/**
 * Signed completion target for a take upload. Storage calls it when an upload
 * finishes, so the server can check the stored size. Undefined only outside
 * Vercel, where storage cannot reach the server.
 */
export function teleprompterUploadCompletion(
  uploadIntentId: string
): { callbackUrl: string; tokenPayload: string } | undefined {
  if (env.VERCEL_ENV !== 'production' && env.VERCEL_ENV !== 'preview') {
    return undefined;
  }
  const origin =
    env.VERCEL_ENV === 'production'
      ? BASE_URL
      : env.VERCEL_URL && `https://${env.VERCEL_URL}`;
  if (!origin) {
    throw new TeleprompterTakeError('take-upload-completion-unavailable', 503);
  }
  return {
    callbackUrl: new URL(
      TELEPROMPTER_TAKE_UPLOAD_COMPLETED_PATH,
      origin
    ).toString(),
    tokenPayload: JSON.stringify({ uploadIntentId }),
  };
}
