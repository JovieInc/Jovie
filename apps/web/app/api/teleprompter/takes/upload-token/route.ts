import {
  type HandleUploadPresignedBody,
  handleUploadPresigned,
} from '@vercel/blob/client';
import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import { rateLimitBy } from '@/lib/api/route-rate-limit';
import {
  type SignedInRouteInput,
  signedInAccess,
} from '@/lib/api/signed-in-access';
import { issueBlobPutUploadToken } from '@/lib/blob-presigned';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { uploadTokenIssueLimiter } from '@/lib/rate-limit';
import {
  isOwnedTakeVideoPath,
  isTeleprompterTakeId,
  TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES,
  TELEPROMPTER_TAKE_MAX_BYTES,
  type TeleprompterTakeContentType,
  teleprompterTakeVideoPath,
} from '@/lib/teleprompter/takes/contract';
import { teleprompterTakeErrorResponse } from '@/lib/teleprompter/takes/route-error';
import { TeleprompterTakeError } from '@/lib/teleprompter/takes/server';

export const runtime = 'nodejs';

const ROUTE = '/api/teleprompter/takes/upload-token';

/**
 * The upload path for a new take. The server names it from the signed-in
 * app user, so the browser never has to know which id owns storage.
 */
export const GET = defineRoute(
  { route: ROUTE, access: signedInAccess() },
  async ({ auth, request }: SignedInRouteInput) => {
    const params = new URL(request.url).searchParams;
    const takeId = params.get('takeId') ?? '';
    const contentType = params.get('contentType') ?? '';
    if (
      !isTeleprompterTakeId(takeId) ||
      !(TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES as readonly string[]).includes(
        contentType
      )
    ) {
      return NextResponse.json(
        { error: 'invalid-take' },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }
    try {
      const pathname = teleprompterTakeVideoPath(
        auth.userId,
        takeId,
        contentType as TeleprompterTakeContentType
      );
      return NextResponse.json({ pathname }, { headers: NO_STORE_HEADERS });
    } catch (error) {
      return teleprompterTakeErrorResponse(error, ROUTE);
    }
  }
);

export const POST = defineRoute(
  {
    route: ROUTE,
    access: signedInAccess(),
    rateLimit: rateLimitBy({
      limiter: uploadTokenIssueLimiter,
      key: ({ auth }) => auth.userId,
      message: 'Too many upload requests. Please try again in a moment.',
    }),
  },
  async ({ auth, request }: SignedInRouteInput) => {
    try {
      const body = (await request.json()) as HandleUploadPresignedBody;
      const response = await handleUploadPresigned({
        body,
        request,
        getSignedToken: async pathname => {
          if (!isOwnedTakeVideoPath(auth.userId, pathname)) {
            throw new TeleprompterTakeError('invalid-take-path', 422);
          }
          return issueBlobPutUploadToken({
            pathname,
            allowedContentTypes: TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES,
            maximumSizeInBytes: TELEPROMPTER_TAKE_MAX_BYTES,
          });
        },
      });
      return NextResponse.json(response, { headers: NO_STORE_HEADERS });
    } catch (error) {
      return teleprompterTakeErrorResponse(error, ROUTE);
    }
  }
);
