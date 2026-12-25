import { NextResponse } from 'next/server';
import { UnauthorizedSessionError } from '@/lib/auth/session-errors';

// A downstream service can also say "Unauthorized". Only a missing app
// session is an expected signed-out read.
export function signedOutResponse(error: unknown) {
  if (!(error instanceof UnauthorizedSessionError)) return null;
  return NextResponse.json(
    { error: 'Unauthorized' },
    {
      status: 401,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        Pragma: 'no-cache',
      },
    }
  );
}
