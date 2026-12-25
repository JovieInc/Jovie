import { NextResponse } from 'next/server';
import { PrivateStorageUnavailable } from '@/lib/blob/private-upload';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { FounderReviewError } from './server';

export async function founderReviewErrorResponse(
  error: unknown,
  route: string
): Promise<NextResponse> {
  if (error instanceof PrivateStorageUnavailable) {
    return NextResponse.json(
      { error: error.message },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
  if (error instanceof FounderReviewError) {
    return NextResponse.json(
      { error: error.code },
      { status: error.status, headers: NO_STORE_HEADERS }
    );
  }
  await captureError('Founder review request failed', error, { route });
  return NextResponse.json(
    { error: 'founder-review-request-failed' },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}
