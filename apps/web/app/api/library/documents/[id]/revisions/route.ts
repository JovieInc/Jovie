import { NextResponse } from 'next/server';
import {
  getSessionContext,
  isUnauthorizedSessionError,
} from '@/lib/auth/session';
import { requireCreatorDocumentAccess } from '@/lib/creator-documents/access';
import { listCreatorDocumentRevisions } from '@/lib/db/creator-documents/revisions';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';

export const runtime = 'nodejs';

export async function GET(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
) {
  try {
    const { profile, user } = await getSessionContext({ requireProfile: true });
    await requireCreatorDocumentAccess({
      userId: user.id,
      profileId: profile!.id,
    });
    const { id } = await context.params;
    const revisions = await listCreatorDocumentRevisions(profile!.id, id);
    return NextResponse.json({ revisions }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (isUnauthorizedSessionError(error)) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    await captureError('Private creator document revisions failed', error, {
      route: '/api/library/documents/[id]/revisions',
      method: 'GET',
    });
    return NextResponse.json(
      { error: 'Unable to load revisions' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
