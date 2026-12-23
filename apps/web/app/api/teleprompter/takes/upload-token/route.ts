import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  type SignedInRouteInput,
  signedInAccess,
} from '@/lib/api/signed-in-access';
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
  StartTeleprompterTakeUploadSchema,
  TELEPROMPTER_TAKE_ALLOWED_CONTENT_TYPES,
  type TeleprompterTakeContentType,
} from '@/lib/teleprompter/takes/contract';
import { teleprompterTakeErrorResponse } from '@/lib/teleprompter/takes/route-error';
import { TeleprompterTakeError } from '@/lib/teleprompter/takes/server';
import {
  createTeleprompterUploadIntent,
  startTeleprompterTakeUpload,
  teleprompterUploadIdentityKey,
} from '@/lib/teleprompter/takes/upload-intents';

export const runtime = 'nodejs';

const ROUTE = '/api/teleprompter/takes/upload-token';

/**
 * Creates the durable, quota-reserving intent that names a new take. Every
 * returned path can be uploaded to at most once.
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

/** Opens the one upload an intent allows and returns a link for each part. */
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
      const parsed = StartTeleprompterTakeUploadSchema.safeParse(
        await request.json().catch(() => null)
      );
      if (!parsed.success) {
        throw new TeleprompterTakeError('invalid-take-upload', 422);
      }
      const { pathname, byteSize } = parsed.data;
      if (!isOwnedTakeVideoPath(auth.userId, pathname)) {
        throw new TeleprompterTakeError('invalid-take-path', 422);
      }
      const upload = await startTeleprompterTakeUpload({
        ownerId: auth.userId,
        uploadIntentId,
        pathname,
        byteSize,
      });
      return NextResponse.json(upload, { headers: NO_STORE_HEADERS });
    } catch (error) {
      return teleprompterTakeErrorResponse(error, ROUTE);
    }
  }
);
