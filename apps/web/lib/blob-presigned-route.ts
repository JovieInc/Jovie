import 'server-only';

import { handleUploadPresigned } from '@vercel/blob/client';
import { NextRequest, NextResponse } from 'next/server';
import { getPlanDisplayName } from '@/lib/entitlements/registry';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  createRateLimitHeaders,
  rateLimitDenialMessage,
  rateLimitDenialStatus,
  uploadTokenIssueLimiter,
} from '@/lib/rate-limit';

type GetBlobPresignedToken = NonNullable<
  Parameters<typeof handleUploadPresigned>[0]['getSignedToken']
>;

const CLIENT_ERROR_MESSAGES = new Set([
  'Creator profile not found',
  'Invalid audio upload pathname',
  'Invalid file upload pathname',
  `${getPlanDisplayName('pro')} plan required for promo downloads`,
]);

/**
 * Deny upload-token issuance when the signed-in user has spent their shared
 * hourly token budget (one limiter across every upload surface). Returns the
 * standard rate-limit denial, or null to continue minting a token.
 */
export async function enforceUploadTokenRateLimit(
  userId: string
): Promise<NextResponse | null> {
  const result = await uploadTokenIssueLimiter.limit(userId);

  if (result.success) return null;

  return NextResponse.json(
    {
      error: rateLimitDenialMessage(
        result,
        'Too many upload requests. Please try again in a moment.'
      ),
    },
    {
      status: rateLimitDenialStatus(result),
      headers: {
        ...NO_STORE_HEADERS,
        ...createRateLimitHeaders(result),
      },
    }
  );
}

export async function handleBlobPresignedUploadTokenRequest(
  request: NextRequest,
  getSignedToken: GetBlobPresignedToken
) {
  try {
    const body = await request.json();
    const response = await handleUploadPresigned({
      body,
      request,
      getSignedToken,
    });

    return NextResponse.json(response, { headers: NO_STORE_HEADERS });
  } catch (err) {
    const isClientError =
      err instanceof Error && CLIENT_ERROR_MESSAGES.has(err.message);
    const message =
      isClientError && err instanceof Error ? err.message : 'Upload failed';

    return NextResponse.json(
      { error: message },
      { status: isClientError ? 400 : 500, headers: NO_STORE_HEADERS }
    );
  }
}
