/**
 * Promo Download Confirm
 *
 * POST: called after client-side Blob upload completes. Records the uploaded
 * file in the promoDownloads table. The blob pathname (NOT the public URL)
 * is stored so download URLs are generated server-side with expiry.
 *
 * GET ?releaseId=…&list=true: the signed-in creator's files for one release,
 * for the release Downloads page. Never returns the blob pathname.
 */

import { and, asc, sql as drizzleSql, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  AudioBlobVerificationError,
  verifyAudioBlob,
} from '@/lib/audio/blob-verifier';
import {
  AUDIO_UPLOAD_POLICIES,
  resolveAudioUploadMime,
} from '@/lib/audio/constants';
import { requireAuth } from '@/lib/auth/require-auth';
import { getSessionContext } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import { promoDownloads } from '@/lib/db/schema/promo-downloads';
import { getPlanDisplayName } from '@/lib/entitlements/registry';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  limitUserOr429,
  userUploadsLimiter,
} from '@/lib/rate-limit/user-cost-limiters';

export const runtime = 'nodejs';

const confirmSchema = z.object({
  releaseId: z.string().uuid(),
  title: z.string().min(1).max(200),
  blobUrl: z.string().url(),
  blobPathname: z.string().min(1),
  fileName: z.string().min(1),
  fileMimeType: z.string(),
  fileSizeBytes: z.number().int().positive().optional(),
});

function slugify(title: string): string {
  const normalized = title.toLowerCase();
  let slug = '';
  let previousWasHyphen = false;

  for (const character of normalized) {
    const code = character.codePointAt(0) ?? 0;
    const isAsciiLowercase = code >= 97 && code <= 122;
    const isDigit = code >= 48 && code <= 57;

    if (isAsciiLowercase || isDigit) {
      slug += character;
      previousWasHyphen = false;
      continue;
    }

    if (!previousWasHyphen && slug.length > 0) {
      slug += '-';
      previousWasHyphen = true;
    }
  }

  while (slug.endsWith('-')) {
    slug = slug.slice(0, -1);
  }

  slug = slug.slice(0, 80);
  while (slug.endsWith('-')) {
    slug = slug.slice(0, -1);
  }

  return slug;
}

const listQuerySchema = z.object({
  releaseId: z.string().uuid(),
  list: z.literal('true'),
});

export async function GET(request: NextRequest) {
  const { userId: clerkUserId, error } = await requireAuth();
  if (error) return error;

  const parsed = listQuerySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams)
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid request' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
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

    // Scoped to the caller's profile, so another creator's release lists empty.
    const files = await db
      .select({
        id: promoDownloads.id,
        title: promoDownloads.title,
        fileName: promoDownloads.fileName,
        fileMimeType: promoDownloads.fileMimeType,
        fileSizeBytes: promoDownloads.fileSizeBytes,
        isActive: promoDownloads.isActive,
        position: promoDownloads.position,
      })
      .from(promoDownloads)
      .where(
        and(
          eq(promoDownloads.releaseId, parsed.data.releaseId),
          eq(promoDownloads.creatorProfileId, profile.id)
        )
      )
      .orderBy(asc(promoDownloads.position));

    return NextResponse.json({ files }, { headers: NO_STORE_HEADERS });
  } catch (err) {
    captureError('Promo download list error', err);
    return NextResponse.json(
      { error: 'Failed to load promo downloads' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: NextRequest) {
  const { userId: clerkUserId, error } = await requireAuth();
  if (error) return error;
  const limited = await limitUserOr429(userUploadsLimiter, clerkUserId);
  if (limited) return limited;

  try {
    const body = await request.json();
    const parsed = confirmSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request', details: parsed.error.format() },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const {
      releaseId,
      title,
      blobPathname,
      fileName,
      fileMimeType,
      fileSizeBytes,
    } = parsed.data;

    // Enforce the promo audio policy server-side: resolve the canonical MIME
    // (blank/octet-stream falls back to extension; contradictory non-audio
    // MIME is rejected) and re-check the size cap.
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

    if (
      fileSizeBytes !== undefined &&
      fileSizeBytes > AUDIO_UPLOAD_POLICIES.promo_download.maxFileSizeBytes
    ) {
      return NextResponse.json(
        { error: 'File too large' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    // Verify user owns this release via their creator profile and has Pro
    const entitlements = await getCurrentUserEntitlements();
    if (!entitlements.isPro) {
      return NextResponse.json(
        { error: `${getPlanDisplayName('pro')} plan required` },
        { status: 403, headers: NO_STORE_HEADERS }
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
      blobUrl: parsed.data.blobUrl,
      blobPathname,
      userId: clerkUserId,
      surface: 'promo_download',
      fileName,
      fileMimeType,
      maxSizeBytes: AUDIO_UPLOAD_POLICIES.promo_download.maxFileSizeBytes,
    });

    // Verify release belongs to this creator
    const [release] = await db
      .select({ id: discogReleases.id })
      .from(discogReleases)
      .where(
        and(
          eq(discogReleases.id, releaseId),
          eq(discogReleases.creatorProfileId, profile.id)
        )
      )
      .limit(1);

    if (!release) {
      return NextResponse.json(
        { error: 'Release not found or not yours' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    // Get next position for this release
    const [maxPos] = await db
      .select({
        max: drizzleSql<number>`COALESCE(MAX(${promoDownloads.position}), -1)`,
      })
      .from(promoDownloads)
      .where(eq(promoDownloads.releaseId, releaseId));

    const nextPosition = (maxPos?.max ?? -1) + 1;

    // Generate unique slug
    let slug = slugify(title);
    if (!slug) slug = 'download';

    // Insert promo download record (store pathname, NOT public URL).
    // Active files require an immutable full-control attestation; uploads
    // stay inactive until that later attestation path records the actor.
    const [record] = await db
      .insert(promoDownloads)
      .values({
        creatorProfileId: profile.id,
        releaseId,
        title,
        slug,
        fileUrl: verifiedBlob.pathname,
        fileName,
        fileSizeBytes: verifiedBlob.sizeBytes,
        fileMimeType: verifiedBlob.canonicalMimeType,
        isActive: false,
        position: nextPosition,
      })
      .returning();

    return NextResponse.json(
      { success: true, promoDownload: record },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    if (err instanceof AudioBlobVerificationError) {
      return NextResponse.json(
        { error: err.message, code: err.code, rule: err.rule, cta: err.cta },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    captureError('Promo download confirm error', err);
    return NextResponse.json(
      { error: 'Failed to confirm upload' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
