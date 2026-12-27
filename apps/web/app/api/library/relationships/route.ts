import { sql as drizzleSql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getSessionContext,
  isUnauthorizedSessionError,
  UnauthorizedSessionError,
} from '@/lib/auth/session';
import { requireCreatorDocumentAccess } from '@/lib/creator-documents/access';
import { db } from '@/lib/db';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import {
  LibraryRelationshipWriteError,
  requireLibraryProfileAccess,
  tagMerchInYouTubeVideo,
  untagMerchInYouTubeVideo,
} from '@/lib/library/track-drawer.server';

export const runtime = 'nodejs';

const mutationSchema = z.object({
  creatorProfileId: z.string().uuid(),
  videoId: z.string().min(1),
  merchCardId: z.string().uuid(),
});

async function readMutation(payload: unknown) {
  const parsed = mutationSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      error: NextResponse.json(
        { error: 'Invalid payload' },
        { status: 400, headers: NO_STORE_HEADERS }
      ),
    };
  }
  const auth = await requireLibraryProfileAccess(parsed.data.creatorProfileId);
  if (auth.error) return auth;
  return { data: parsed.data };
}

export async function POST(request: Request) {
  try {
    const auth = await readMutation(await request.json().catch(() => null));
    if ('error' in auth) return auth.error;
    return NextResponse.json(
      { relationship: await tagMerchInYouTubeVideo(auth.data) },
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (error instanceof LibraryRelationshipWriteError) {
      return NextResponse.json(
        { error: error.message },
        {
          status: error.code === 'not_found' ? 404 : 409,
          headers: NO_STORE_HEADERS,
        }
      );
    }
    await captureError('Library relationship POST failed', error, {
      route: '/api/library/relationships',
      method: 'POST',
    });
    return NextResponse.json(
      { error: 'Internal error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const auth = await readMutation({
      creatorProfileId: searchParams.get('creatorProfileId'),
      videoId: searchParams.get('videoId'),
      merchCardId: searchParams.get('merchCardId'),
    });
    if ('error' in auth) return auth.error;
    await untagMerchInYouTubeVideo(auth.data);
    return NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (error instanceof LibraryRelationshipWriteError) {
      return NextResponse.json(
        { error: error.message },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    await captureError('Library relationship DELETE failed', error, {
      route: '/api/library/relationships',
      method: 'DELETE',
    });
    return NextResponse.json(
      { error: 'Internal error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

// A manual association is local to Work. It never edits the YouTube video.
export async function PATCH(request: Request) {
  try {
    const { profile, user } = await getSessionContext();
    if (!profile) throw new UnauthorizedSessionError();
    await requireCreatorDocumentAccess({
      userId: user.id,
      profileId: profile.id,
      ownerOnly: true,
    });
    const parsed = z
      .object({ videoId: z.string().uuid(), releaseId: z.string().uuid() })
      .safeParse(await request.json().catch(() => null));
    if (!parsed.success)
      return NextResponse.json(
        { error: 'Invalid selection' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    const { videoId, releaseId } = parsed.data;
    const result = await db.execute<{ id: string }>(drizzleSql`
 INSERT INTO youtube_video_release_links(video_id,release_id,match_source,confidence,status,approved_by,approved_at)
 SELECT v.id,r.id,'manual',1,'approved',${user.id},now()
 FROM youtube_videos v JOIN discog_releases r ON r.creator_profile_id=v.creator_profile_id
 WHERE v.id=${videoId} AND r.id=${releaseId} AND v.creator_profile_id=${profile.id} AND r.deleted_at IS NULL
 ON CONFLICT (video_id) DO UPDATE SET release_id=excluded.release_id,recording_id=NULL,isrc=NULL,
 match_source='manual',confidence=1,status='approved',approved_by=excluded.approved_by,approved_at=now(),updated_at=now(),rejection_reason=NULL,rationale=NULL
 RETURNING id
 `);
    return new Response(null, {
      status: result.rows.length ? 204 : 404,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    if (isUnauthorizedSessionError(error))
      return new Response(null, { status: 401, headers: NO_STORE_HEADERS });
    await captureError('Video attachment failed', error, {
      route: '/api/library/relationships',
      method: 'PATCH',
    });
    return new Response(null, { status: 500, headers: NO_STORE_HEADERS });
  }
}
