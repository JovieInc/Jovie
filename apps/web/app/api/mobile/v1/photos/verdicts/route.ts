import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import { photoVerdictBatch } from '@/lib/mobile/photos/contract';
import {
  mobilePhotoAccess,
  photoServiceUnavailable,
} from '@/lib/mobile/photos/route';
import { recordPhotoVerdicts } from '@/lib/mobile/photos/store';

export const runtime = 'nodejs';

export const POST = defineRoute(
  {
    route: '/api/mobile/v1/photos/verdicts',
    access: mobilePhotoAccess,
    body: {
      schema: photoVerdictBatch,
      redactParseErrors: true,
      invalidBody: () => ({ error: 'Invalid photo verdict batch' }),
    },
  },
  async ({ auth, body }) => {
    try {
      const inserted = await recordPhotoVerdicts(auth, body);
      return NextResponse.json({ inserted });
    } catch (error) {
      return photoServiceUnavailable('mobile.photos.verdicts', error);
    }
  }
);
