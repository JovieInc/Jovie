import * as Sentry from '@sentry/nextjs';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { buildReleaseTasksRoute } from '@/constants/routes';
import { getCachedAuth } from '@/lib/auth/cached';
import { mergeOwnedArtworkMetadata } from '@/lib/chat/release-writes';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { logDeniedVerdict } from '@/lib/entitlements/demand-signal';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';
import { presentDenial } from '@/lib/entitlements/surfaces';
import { decideEntitlement } from '@/lib/entitlements/verdict';
import { createAuthenticatedCorsHeaders } from '@/lib/http/headers';
import {
  limitUserOr429,
  userAiGenerationLimiter,
} from '@/lib/rate-limit/user-cost-limiters';
import { isArtworkClearedForCanvas } from '@/lib/services/canvas/artwork-face-clearance';
import {
  artworkFaceReviewKey,
  readArtworkFaceReview,
} from '@/lib/services/canvas/artwork-face-review';
import {
  buildCanvasMetadata,
  getCanvasGenerationJob,
  startCanvasGeneration,
  validateArtworkForCanvas,
} from '@/lib/services/canvas/service';

export const maxDuration = 30;

const generateCanvasSchema = z.object({
  releaseId: z.string().uuid(),
  motionType: z
    .enum(['zoom', 'pan', 'particles', 'morph', 'ambient'])
    .optional()
    .default('ambient'),
  removeText: z.boolean().optional().default(true),
  upscale: z.boolean().optional().default(true),
});

const statusCheckSchema = z.object({
  jobId: z.string().uuid(),
});

/**
 * POST /api/canvas/generate
 *
 * Start a canvas generation job for a release.
 * Returns the job ID for polling status.
 */
export async function POST(req: Request) {
  const corsHeaders = createAuthenticatedCorsHeaders(
    req.headers.get('origin'),
    'POST, OPTIONS'
  );

  const { userId } = await getCachedAuth();
  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: corsHeaders }
    );
  }

  // Canvas is generated artwork: the album-art entitlement (Pro and up).
  try {
    const entitlements = await getCurrentUserEntitlements();
    const verdict = decideEntitlement(entitlements, 'canGenerateAlbumArt');
    if (!verdict.allowed) {
      await logDeniedVerdict(verdict, {
        surface: 'api',
        source: 'api-route',
        userId,
        plan: entitlements.plan,
      });
      const denial = presentDenial(verdict, 'api');
      return NextResponse.json(denial.body, {
        status: denial.status,
        headers: corsHeaders,
      });
    }
  } catch {
    return NextResponse.json(
      { error: 'Unable to verify plan status. Please try again.' },
      { status: 503, headers: corsHeaders }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON body' },
      { status: 400, headers: corsHeaders }
    );
  }

  const parseResult = generateCanvasSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: 'Invalid request',
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400, headers: corsHeaders }
    );
  }

  const { releaseId, motionType, removeText, upscale } = parseResult.data;
  const limited = await limitUserOr429(userAiGenerationLimiter, userId, {
    headers: corsHeaders,
  });
  if (limited) return limited;

  try {
    // Verify the release belongs to the user
    const [release] = await db
      .select({
        id: discogReleases.id,
        title: discogReleases.title,
        artworkUrl: discogReleases.artworkUrl,
        creatorProfileId: discogReleases.creatorProfileId,
        metadata: discogReleases.metadata,
      })
      .from(discogReleases)
      .where(eq(discogReleases.id, releaseId))
      .limit(1);

    if (!release) {
      return NextResponse.json(
        { error: 'Release not found' },
        { status: 404, headers: corsHeaders }
      );
    }

    // Verify the authenticated user owns this release's profile
    const [profile] = await db
      .select({
        id: creatorProfiles.id,
        displayName: creatorProfiles.displayName,
        clerkId: users.clerkId,
      })
      .from(creatorProfiles)
      .innerJoin(users, eq(users.id, creatorProfiles.userId))
      .where(eq(creatorProfiles.id, release.creatorProfileId))
      .limit(1);

    if (!profile || profile.clerkId !== userId) {
      return NextResponse.json(
        { error: 'Release not found' },
        { status: 404, headers: corsHeaders }
      );
    }

    // Validate artwork
    if (!release.artworkUrl) {
      return NextResponse.json(
        {
          error: 'No artwork available',
          message:
            'This release has no album artwork. Upload artwork first, then generate a canvas.',
        },
        { status: 400, headers: corsHeaders }
      );
    }

    const artworkValidation = validateArtworkForCanvas(release.artworkUrl);
    if (!artworkValidation.valid) {
      return NextResponse.json(
        { error: artworkValidation.error },
        { status: 400, headers: corsHeaders }
      );
    }

    const faceReview = readArtworkFaceReview(
      release.metadata,
      release.artworkUrl
    );
    const reviewRequired = () =>
      NextResponse.json(
        {
          error:
            'Review all faces in the current artwork before generating a Canvas.',
          reviewPath: buildReleaseTasksRoute(release.id),
        },
        { status: 409, headers: corsHeaders }
      );
    if (!faceReview || !isArtworkClearedForCanvas(faceReview)) {
      return reviewRequired();
    }

    const jobId = crypto.randomUUID();
    const metadataPatch = {
      ...buildCanvasMetadata('not_set'),
      canvasJobId: jobId,
    };
    // Admit the job only if the artwork and its review still match the
    // authorized snapshot. Merge the patch without replacing other metadata.
    const admitted = await mergeOwnedArtworkMetadata({
      releaseId,
      creatorProfileId: profile.id,
      artworkUrl: release.artworkUrl,
      patch: metadataPatch,
      expected: { key: artworkFaceReviewKey, value: faceReview },
    });

    if (!admitted) {
      return reviewRequired();
    }

    const job = await startCanvasGeneration(jobId, release.creatorProfileId, {
      releaseId: release.id,
      artworkUrl: release.artworkUrl,
      releaseTitle: release.title,
      artistName: profile.displayName ?? 'Artist',
      style: {
        motionType,
        removeText,
        upscale,
      },
    });

    Sentry.addBreadcrumb({
      category: 'canvas',
      message: 'Canvas generation started via API',
      data: { jobId: job.id, releaseId },
      level: 'info',
    });

    return NextResponse.json(
      {
        success: true,
        jobId: job.id,
        status: job.status,
        message:
          'Canvas generation job created. Video generation will be available once an AI video provider is configured.',
      },
      { status: 201, headers: corsHeaders }
    );
  } catch (error) {
    Sentry.captureException(error, {
      tags: { feature: 'canvas-generation' },
      extra: { userId, releaseId },
    });

    return NextResponse.json(
      { error: 'Failed to start canvas generation' },
      { status: 500, headers: corsHeaders }
    );
  }
}

/**
 * GET /api/canvas/generate?jobId=xxx
 *
 * Check the status of a canvas generation job.
 */
export async function GET(req: Request) {
  const corsHeaders = createAuthenticatedCorsHeaders(
    req.headers.get('origin'),
    'GET, OPTIONS'
  );

  const { userId } = await getCachedAuth();
  if (!userId) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: corsHeaders }
    );
  }

  const { searchParams } = new URL(req.url);
  const parseResult = statusCheckSchema.safeParse({
    jobId: searchParams.get('jobId'),
  });

  if (!parseResult.success) {
    return NextResponse.json(
      { error: 'Invalid jobId parameter' },
      { status: 400, headers: corsHeaders }
    );
  }

  const job = getCanvasGenerationJob(parseResult.data.jobId);
  if (!job) {
    return NextResponse.json(
      { error: 'Job not found' },
      { status: 404, headers: corsHeaders }
    );
  }

  // Verify the authenticated user owns the profile that created this job
  const [owner] = await db
    .select({ clerkId: users.clerkId })
    .from(creatorProfiles)
    .innerJoin(users, eq(users.id, creatorProfiles.userId))
    .where(eq(creatorProfiles.id, job.creatorProfileId))
    .limit(1);

  if (!owner || owner.clerkId !== userId) {
    return NextResponse.json(
      { error: 'Job not found' },
      { status: 404, headers: corsHeaders }
    );
  }

  return NextResponse.json(
    {
      jobId: job.id,
      status: job.status,
      releaseId: job.releaseId,
      result: job.result ?? null,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    },
    { headers: corsHeaders }
  );
}
