import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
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

export const runtime = 'nodejs';

export const POST = defineRoute(
  { route: '/api/mobile/v1/photos/approved', access: mobilePhotoAccess },
  async ({ request, auth }) => {
    try {
      const { meta, photos } = await parseApprovedPhotoUpload(request);
      const result = await approveMobilePhoto(auth, meta, photos);
      return NextResponse.json(result);
    } catch (error) {
      if (error instanceof PhotoUploadError)
        return photoError(error.message, error.status);
      return photoServiceUnavailable('mobile.photos.approved', error);
    }
  }
);
