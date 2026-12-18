/**
 * Library Audio Confirm
 *
 * Called after a client-side Blob upload completes. Verifies release ownership
 * and attaches the public audio URL to the matching recording.
 */

import { and, eq, isNull } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  AudioBlobVerificationError,
  verifyAudioBlob,
} from '@/lib/audio/blob-verifier';
import { resolveAudioUploadMime } from '@/lib/audio/constants';
import { matchReleaseAudio } from '@/lib/audio/match-release-audio';
import { listReleaseRecordings } from '@/lib/audio/resolve-release-recording';
import { requireAuth } from '@/lib/auth/require-auth';
import { getSessionContext } from '@/lib/auth/session';
import { invalidateReleaseCaches } from '@/lib/cache/releases';
import { db } from '@/lib/db';
import { discogRecordings } from '@/lib/db/schema/content';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  limitUserOr429,
  userUploadsLimiter,
} from '@/lib/rate-limit/user-cost-limiters';

export const runtime = 'nodejs';

const confirmSchema = z.object({
  releaseId: z.string().uuid(),
  blobUrl: z.string().url(),
  blobPathname: z.string().min(1),
  fileName: z.string().min(1),
  fileMimeType: z.string(),
  fileSizeBytes: z.number().int().positive().optional(),
});

export async function POST(request: NextRequest) {
  const { userId: clerkUserId, error } = await requireAuth();
  if (error) return error;
  const limited = await limitUserOr429(userUploadsLimiter, clerkUserId);
  if (limited) return limited;

  try {
    const parsed = confirmSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request', details: parsed.error.format() },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { releaseId, blobUrl, blobPathname, fileName, fileMimeType } =
      parsed.data;
    // Resolve the canonical upload MIME: blank/octet-stream falls back to the
    // file extension; contradictory non-audio MIME is rejected.
    const canonicalMimeType = resolveAudioUploadMime({
      name: fileName,
      type: fileMimeType,
    });
    if (!canonicalMimeType) {
      return NextResponse.json(
        { error: 'Unsupported audio file type' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const { profile } = await getSessionContext({
      clerkUserId,
      requireUser: true,
      requireProfile: false,
    });

    if (!profile) {
      return NextResponse.json(
        { error: 'Creator profile not found' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const verifiedBlob = await verifyAudioBlob({
      blobUrl,
      blobPathname,
      userId: clerkUserId,
      surface: 'library',
      fileName,
      fileMimeType,
      maxSizeBytes: 157_286_400,
    });

    const tracks = await listReleaseRecordings(releaseId, profile.id);
    if (tracks.length === 0) {
      return NextResponse.json(
        { error: 'Release recording not found' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const recording = matchReleaseAudio(fileName, tracks);
    if (!recording) {
      return NextResponse.json(
        {
          error:
            'Rename the audio file to match a unique track title on this release and try again.',
        },
        { status: 422, headers: NO_STORE_HEADERS }
      );
    }

    const hasAudio = recording.previewUrl || recording.audioUrl;
    const isRetry =
      recording.previewUrl === verifiedBlob.url &&
      recording.audioUrl === verifiedBlob.url;
    if (hasAudio && !isRetry) {
      return NextResponse.json(
        { error: 'Release already has audio' },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }

    if (!isRetry) {
      const [attached] = await db
        .update(discogRecordings)
        .set({
          previewUrl: verifiedBlob.url,
          audioUrl: verifiedBlob.url,
          audioFormat: verifiedBlob.canonicalMimeType,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(discogRecordings.id, recording.recordingId),
            eq(discogRecordings.creatorProfileId, profile.id),
            isNull(discogRecordings.previewUrl),
            isNull(discogRecordings.audioUrl)
          )
        )
        .returning({ id: discogRecordings.id });

      if (!attached) {
        return NextResponse.json(
          { error: 'Release already has audio' },
          { status: 409, headers: NO_STORE_HEADERS }
        );
      }
    }

    invalidateReleaseCaches(clerkUserId, profile.id);

    return NextResponse.json(
      {
        success: true,
        previewUrl: verifiedBlob.url,
        recordingId: recording.recordingId,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof AudioBlobVerificationError) {
      return NextResponse.json(
        { error: err.message, code: err.code, rule: err.rule, cta: err.cta },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    captureError('Library audio confirm error', err);
    return NextResponse.json(
      { error: 'Failed to confirm audio upload' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
