/**
 * POST /api/dsp/matches/[id]/confirm
 *
 * Confirms a DSP artist match.
 * After confirmation, can trigger track enrichment to add links.
 *
 * Authentication: Required (creator must own the profile)
 */

import { and, eq, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCachedAuth } from '@/lib/auth/cached';
import { db } from '@/lib/db';
import { dspCatalogScans } from '@/lib/db/schema/dsp-catalog-scan';
import { dspArtistMatches } from '@/lib/db/schema/dsp-enrichment';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { processCatalogScanStandalone } from '@/lib/dsp-enrichment/jobs/catalog-scan';
import { captureError, captureWarning } from '@/lib/error-tracking';
import { enqueueDspTrackEnrichmentJob } from '@/lib/ingestion/jobs';
import { scheduleAfter } from '@/lib/next/schedule-after';
import { writeServerLog } from '@/lib/utils/server-log';

// ============================================================================
// Request Schema
// ============================================================================

const confirmRequestSchema = z.object({
  profileId: z.string().uuid(),
});

// ============================================================================
// Validation
// ============================================================================

type MatchData = {
  id: string;
  creatorProfileId: string;
  status: string;
  providerId: string;
  externalArtistId: string | null;
};

async function validateConfirmRequest(
  matchId: string,
  body: unknown
): Promise<{ error: NextResponse } | { profileId: string; match: MatchData }> {
  const { userId } = await getCachedAuth();
  if (!userId) {
    return {
      error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }

  const parsed = confirmRequestSchema.safeParse(body);
  if (!parsed.success) {
    return {
      error: NextResponse.json(
        {
          success: false,
          error: 'Invalid request',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      ),
    };
  }

  const { profileId } = parsed.data;

  const [profile] = await db
    .select({ id: creatorProfiles.id, userId: creatorProfiles.userId })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId))
    .limit(1);

  if (!profile) {
    return {
      error: NextResponse.json(
        { success: false, error: 'Profile not found' },
        { status: 404 }
      ),
    };
  }

  if (profile.userId !== userId) {
    return {
      error: NextResponse.json(
        {
          success: false,
          error: 'You do not have permission to modify this profile',
        },
        { status: 403 }
      ),
    };
  }

  const [match] = await db
    .select({
      id: dspArtistMatches.id,
      creatorProfileId: dspArtistMatches.creatorProfileId,
      status: dspArtistMatches.status,
      providerId: dspArtistMatches.providerId,
      externalArtistId: dspArtistMatches.externalArtistId,
    })
    .from(dspArtistMatches)
    .where(eq(dspArtistMatches.id, matchId))
    .limit(1);

  if (!match) {
    return {
      error: NextResponse.json(
        { success: false, error: 'Match not found' },
        { status: 404 }
      ),
    };
  }

  if (match.creatorProfileId !== profileId) {
    return {
      error: NextResponse.json(
        { success: false, error: 'Match does not belong to this profile' },
        { status: 403 }
      ),
    };
  }

  if (match.status === 'confirmed' || match.status === 'auto_confirmed') {
    return {
      error: NextResponse.json(
        { success: false, error: 'Match is already confirmed' },
        { status: 400 }
      ),
    };
  }

  return { profileId, match };
}

// ============================================================================
// Route Handler
// ============================================================================

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: matchId } = await params;
    const body = await request.json();
    const validation = await validateConfirmRequest(matchId, body);
    if ('error' in validation) return validation.error;
    const { profileId, match } = validation;

    // Update match status to confirmed
    const now = new Date();
    await db
      .update(dspArtistMatches)
      .set({
        status: 'confirmed',
        confirmedAt: now,
        confirmedBy: null, // Could store Clerk user ID here if needed
        updatedAt: now,
      })
      .where(eq(dspArtistMatches.id, matchId));

    // Enqueue track enrichment job to add DSP links to tracks
    if (match.externalArtistId) {
      try {
        await enqueueDspTrackEnrichmentJob({
          creatorProfileId: profileId,
          matchId,
          providerId: match.providerId as
            | 'apple_music'
            | 'deezer'
            | 'musicbrainz',
          externalArtistId: match.externalArtistId,
        });
      } catch (enrichmentError) {
        // Log but don't fail the confirmation - enrichment can be retried
        await captureWarning(
          'Failed to enqueue track enrichment job after match confirmation',
          enrichmentError,
          { route: '/api/dsp/matches/[id]/confirm', matchId, profileId }
        );
      }
    }

    // Auto-trigger catalog scan for Spotify matches (first scan only)
    if (match.providerId === 'spotify' && match.externalArtistId) {
      try {
        const [existingScan] = await db
          .select({ id: dspCatalogScans.id })
          .from(dspCatalogScans)
          .where(
            and(
              eq(dspCatalogScans.creatorProfileId, profileId),
              eq(dspCatalogScans.providerId, 'spotify'),
              or(
                eq(dspCatalogScans.status, 'pending'),
                eq(dspCatalogScans.status, 'running'),
                eq(dspCatalogScans.status, 'completed')
              )
            )
          )
          .limit(1);

        if (!existingScan) {
          const [newScan] = await db
            .insert(dspCatalogScans)
            .values({
              creatorProfileId: profileId,
              providerId: 'spotify',
              externalArtistId: match.externalArtistId,
              status: 'pending',
            })
            .returning({ id: dspCatalogScans.id });

          scheduleAfter(() =>
            processCatalogScanStandalone({
              creatorProfileId: profileId,
              spotifyArtistId: match.externalArtistId,
              scanId: newScan.id,
            }).catch(scanErr => {
              writeServerLog(
                'error',
                '[catalog-scan] Auto-scan after match confirm failed',
                scanErr
              );
            })
          );
        }
      } catch (autoScanError) {
        await captureWarning(
          'Failed to auto-trigger catalog scan after Spotify match confirm',
          autoScanError,
          { route: '/api/dsp/matches/[id]/confirm', matchId, profileId }
        );
      }
    }

    return NextResponse.json({
      success: true,
      matchId,
      message: 'Match confirmed successfully',
    });
  } catch (error) {
    await captureError('DSP Match confirmation failed', error, {
      route: '/api/dsp/matches/[id]/confirm',
    });

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Internal server error',
      },
      { status: 500 }
    );
  }
}
