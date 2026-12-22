import {
  type HandleUploadPresignedBody,
  handleUploadPresigned,
} from '@vercel/blob/client';
import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  type SignedInRouteInput,
  signedInAccess,
} from '@/lib/api/signed-in-access';
import { issueBlobPutUploadToken } from '@/lib/blob-presigned';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  createRateLimitHeaders,
  getClientIP,
  rateLimitDenialStatus,
  teleprompterUploadIpLimiter,
  teleprompterUploadUserLimiter,
} from '@/lib/rate-limit';
import {
  limitUserOr429,
  userUploadsLimiter,
} from '@/lib/rate-limit/user-cost-limiters';
import {
  isOwnedTakeVideoPath,
  isTeleprompterTakeId,
  TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES,
  TELEPROMPTER_TAKE_MAX_BYTES,
  type TeleprompterTakeContentType,
} from '@/lib/teleprompter/takes/contract';
import {
  getTakeWebhookPublicKey,
  requirePrivateTakeStorage,
} from '@/lib/teleprompter/takes/private-storage';
import { teleprompterTakeErrorResponse } from '@/lib/teleprompter/takes/route-error';
import {
  enforceTeleprompterUploadSizeLimit,
  TeleprompterTakeError,
} from '@/lib/teleprompter/takes/server';
import { teleprompterUploadCompletion } from '@/lib/teleprompter/takes/upload-completion';
import {
  bindTeleprompterUploadTokenExpiry,
  createTeleprompterUploadIntent,
  issueTeleprompterUploadIntent,
  teleprompterUploadIdentityKey,
} from '@/lib/teleprompter/takes/upload-intents';

export const runtime = 'nodejs';

const ROUTE = '/api/teleprompter/takes/upload-token';

/**
 * Creates the durable, quota-reserving intent that names a new take. Every
 * returned path can mint at most one direct-upload token.
 */
export const GET = defineRoute(
  { route: ROUTE, access: signedInAccess() },
  async ({ auth, request }: SignedInRouteInput) => {
    const params = new URL(request.url).searchParams;
    const contentType = params.get('contentType') ?? '';
    if (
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
      const [userLimit, ipLimit] = await Promise.all([
        teleprompterUploadUserLimiter.limit(`user:${auth.userId}`),
        teleprompterUploadIpLimiter.limit(
          `ip:${teleprompterUploadIdentityKey(getClientIP(request))}`
        ),
      ]);
      const denied = !userLimit.success
        ? userLimit
        : !ipLimit.success
          ? ipLimit
          : null;
      if (denied) {
        return NextResponse.json(
          {
            error: denied.unavailable
              ? 'take-upload-admission-unavailable'
              : 'take-upload-rate-limited',
          },
          {
            status: rateLimitDenialStatus(denied),
            headers: {
              ...NO_STORE_HEADERS,
              ...createRateLimitHeaders(denied),
            },
          }
        );
      }
      const intent = await createTeleprompterUploadIntent({
        ownerId: auth.userId,
        contentType: contentType as TeleprompterTakeContentType,
      });
      return NextResponse.json(intent, { headers: NO_STORE_HEADERS });
    } catch (error) {
      return teleprompterTakeErrorResponse(error, ROUTE);
    }
  }
);

export const POST = defineRoute(
  { route: ROUTE, access: signedInAccess() },
  async ({ auth, request }: SignedInRouteInput) => {
    const limited = await limitUserOr429(userUploadsLimiter, auth.userId);
    if (limited) return limited;
    try {
      const uploadIntentId = new URL(request.url).searchParams.get(
        'uploadIntentId'
      );
      if (!uploadIntentId || !isTeleprompterTakeId(uploadIntentId)) {
        throw new TeleprompterTakeError('invalid-upload-intent', 422);
      }
      const completion = teleprompterUploadCompletion(uploadIntentId);
      const body = (await request.json()) as HandleUploadPresignedBody;
      const response = await handleUploadPresigned({
        body,
        request,
        webhookPublicKey: getTakeWebhookPublicKey(),
        ...(completion
          ? {
              onUploadCompleted: async completed => {
                await enforceTeleprompterUploadSizeLimit(completed);
              },
            }
          : {}),
        getSignedToken: async pathname => {
          if (!isOwnedTakeVideoPath(auth.userId, pathname)) {
            throw new TeleprompterTakeError('invalid-take-path', 422);
          }
          // Before the intent is used up, so a refusal can be retried.
          const storage = await requirePrivateTakeStorage();
          const contentType = await issueTeleprompterUploadIntent({
            ownerId: auth.userId,
            uploadIntentId,
            pathname,
          });
          const uploadToken = await issueBlobPutUploadToken({
            pathname,
            allowedContentTypes: [contentType],
            maximumSizeInBytes: TELEPROMPTER_TAKE_MAX_BYTES,
            completion,
            storage,
          });
          await bindTeleprompterUploadTokenExpiry({
            ownerId: auth.userId,
            uploadIntentId,
            tokenValidUntil: uploadToken.token.validUntil,
          });
          return uploadToken;
        },
      });
      return NextResponse.json(response, { headers: NO_STORE_HEADERS });
    } catch (error) {
      return teleprompterTakeErrorResponse(error, ROUTE);
    }
  }
);
