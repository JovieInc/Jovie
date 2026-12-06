import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { getBlobWithRetry } from '@/lib/blob/get-with-retry';
import {
  createPhotoMediaProof,
  verifyPhotoMediaProof,
} from '@/lib/mobile/photos/media-link';
import {
  mobilePhotoAccess,
  photoError,
  photoServiceUnavailable,
} from '@/lib/mobile/photos/route';
import { findOwnedPhotoVersion } from '@/lib/mobile/photos/store';

export const runtime = 'nodejs';

export const GET = defineRoute(
  {
    route: '/api/mobile/v1/photos/versions/[versionId]',
    access: mobilePhotoAccess,
  },
  async (
    { request, auth },
    context: { params: Promise<{ versionId: string }> }
  ) => {
    try {
      const { versionId } = await context.params;
      if (!z.uuid().safeParse(versionId).success)
        return photoError('Photo version not found', 404);

      const { profileId } = auth;
      const url = new URL(request.url);
      const proof = url.searchParams.get('proof');
      if (
        proof !== null &&
        !verifyPhotoMediaProof(profileId, versionId, proof)
      ) {
        return photoError('Photo version not found', 404);
      }
      const version = await findOwnedPhotoVersion(auth, versionId);
      if (!version) return photoError('Photo version not found', 404);

      if (proof === null) {
        const link = createPhotoMediaProof(profileId, versionId);
        return NextResponse.json({
          url: `${url.pathname}?proof=${link.proof}`,
          expiresAt: link.expiresAt,
        });
      }
      const blob = await getBlobWithRetry(
        version.storageKey,
        {
          access: 'private',
          useCache: false,
          abortSignal: request.signal,
        },
        'mobile.photos.version'
      );
      if (!blob || blob.statusCode !== 200 || !blob.stream) {
        return photoError('Photo version not found', 404);
      }
      return new Response(blob.stream, {
        headers: {
          'Cache-Control': 'private, no-store',
          'Content-Type': 'image/jpeg',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch (error) {
      return photoServiceUnavailable('mobile.photos.version', error);
    }
  }
);
