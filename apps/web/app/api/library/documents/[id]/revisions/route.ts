import { NextResponse } from 'next/server';
import { defineRoute } from '@/lib/api/route-pipeline';
import { signedInAccess } from '@/lib/api/signed-in-access';
import { getSessionContext } from '@/lib/auth/session';
import { requireCreatorDocumentAccess } from '@/lib/creator-documents/access';
import { listCreatorDocumentRevisions } from '@/lib/db/creator-documents/revisions';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';

export const runtime = 'nodejs';

interface RouteParams {
  readonly params: Promise<{ readonly id: string }>;
}

const ROUTE = '/api/library/documents/[id]/revisions';

export const GET = defineRoute(
  { route: ROUTE, access: signedInAccess() },
  async (_input, { params }: RouteParams) => {
    try {
      const { profile, user } = await getSessionContext({
        requireProfile: true,
      });
      const profileId = profile?.id;
      if (!profileId) {
        return NextResponse.json(
          { error: 'Profile required' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      await requireCreatorDocumentAccess({ userId: user.id, profileId });
      const { id } = await params;
      const revisions = await listCreatorDocumentRevisions(profileId, id);
      return NextResponse.json({ revisions }, { headers: NO_STORE_HEADERS });
    } catch (error) {
      await captureError('Private creator document revisions failed', error, {
        route: ROUTE,
        method: 'GET',
      });
      return NextResponse.json(
        { error: 'Unable to load revisions' },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
  }
);
