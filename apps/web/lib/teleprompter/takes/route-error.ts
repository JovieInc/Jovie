import 'server-only';

import { NextResponse } from 'next/server';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { logger } from '@/lib/utils/logger';
import { TeleprompterTakeError } from './server';

export async function teleprompterTakeErrorResponse(
  error: unknown,
  route: string
): Promise<NextResponse> {
  if (error instanceof TeleprompterTakeError && error.status < 500) {
    return NextResponse.json(
      { error: error.code },
      { status: error.status, headers: NO_STORE_HEADERS }
    );
  }
  // A named storage step keeps its code so the caller sees which step broke;
  // the underlying error stays in logs and error tracking, never the body.
  const code =
    error instanceof TeleprompterTakeError ? error.code : 'internal-error';
  const cause = error instanceof TeleprompterTakeError ? error.cause : error;
  logger.error('[teleprompter-takes] request failed', {
    route,
    code,
    error: cause,
  });
  await captureError('Teleprompter take request failed', cause, {
    route,
    code,
  });
  return NextResponse.json(
    { error: code },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}
