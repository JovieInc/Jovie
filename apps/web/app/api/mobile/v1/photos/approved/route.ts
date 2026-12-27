import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import { PrivateStorageUnavailable } from '@/lib/blob/private-upload';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { readApprovedPhotoPage } from '@/lib/mobile/photos/approved-read';
import { approvedPhotoRead } from '@/lib/mobile/photos/contract';
import {
  mobilePhotoAccess,
  photoError,
  photoServiceUnavailable,
} from '@/lib/mobile/photos/route';
import { approveMobilePhoto } from '@/lib/mobile/photos/store';
import {
  PhotoUploadError,
  parseApprovedPhotoUpload,
} from '@/lib/mobile/photos/upload';
import {
  limitUserOr429,
  userUploadsLimiter,
} from '@/lib/rate-limit/user-cost-limiters';

export const runtime = 'nodejs';

export const POST = defineRoute(
  { route: '/api/mobile/v1/photos/approved', access: mobilePhotoAccess },
  async ({ request, auth }) => {
    const limited = await limitUserOr429(userUploadsLimiter, auth.userId);
    if (limited) return limited;
    try {
      const { meta, photos } = await parseApprovedPhotoUpload(request);
      const result = await approveMobilePhoto(auth, meta, photos);
      return NextResponse.json(result);
    } catch (error) {
      if (error instanceof PrivateStorageUnavailable)
        return photoError(error.message, 503);
      if (error instanceof PhotoUploadError)
        return photoError(error.message, error.status);
      return photoServiceUnavailable('mobile.photos.approved', error);
    }
  }
);

export const GET = defineRoute(
  { route: '/api/mobile/v1/photos/approved', access: mobilePhotoAccess },
  async ({ request, auth }) => {
    const params = new URL(request.url).searchParams;
    const links = params.get('includeLinks');
    if (links !== null && links !== 'true' && links !== 'false')
      return photoError('Invalid includeLinks value', 400);
    const query = approvedPhotoRead.safeParse({
      cursor: params.get('cursor') ?? undefined,
      includeLinks: links === 'true',
    });
    if (!query.success) return photoError('Invalid photo cursor', 400);
    try {
      return NextResponse.json(await readApprovedPhotoPage(auth, query.data), {
        headers: NO_STORE_HEADERS,
      });
    } catch (error) {
      return photoServiceUnavailable('mobile.photos.approved.list', error);
    }
  }
);
