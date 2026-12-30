import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getSessionContext,
  isUnauthorizedSessionError,
  UnauthorizedSessionError,
} from '@/lib/auth/session';
import { requireCreatorDocumentAccess } from '@/lib/creator-documents/access';
import { saveRevisionInputSchema } from '@/lib/creator-documents/domain';
import {
  CreatorDocumentConflictError,
  deleteCreatorDocument,
  saveCreatorDocumentRevision,
} from '@/lib/db/creator-documents/store';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { richTextDocumentToPlainText } from '@/lib/rich-text/extensions';

export const runtime = 'nodejs';

export async function PATCH(
  request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
) {
  try {
    const { profile, user } = await getSessionContext();
    if (!profile) throw new UnauthorizedSessionError();
    await requireCreatorDocumentAccess({
      userId: user.id,
      profileId: profile.id,
    });
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = saveRevisionInputSchema.safeParse(
      body && typeof body === 'object'
        ? { ...body, documentId: id }
        : { documentId: id }
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid document revision' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const plainText = richTextDocumentToPlainText(parsed.data.content);
    if (plainText.length > 100_000) {
      return NextResponse.json(
        { error: 'Invalid document revision' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    const revision = await saveCreatorDocumentRevision({
      ...parsed.data,
      plainText,
      creatorProfileId: profile.id,
      userId: user!.id,
    });
    return NextResponse.json({ revision }, { headers: NO_STORE_HEADERS });
  } catch (error) {
    if (isUnauthorizedSessionError(error)) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    if (
      error instanceof CreatorDocumentConflictError &&
      error.code === 'revision_conflict'
    ) {
      return NextResponse.json(
        { error: error.message },
        { status: 409, headers: NO_STORE_HEADERS }
      );
    }
    await captureError('Private creator document revision save failed', error, {
      route: '/api/library/documents/[id]',
      method: 'PATCH',
    });
    return NextResponse.json(
      { error: 'Document was not saved' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { readonly params: Promise<{ readonly id: string }> }
) {
  try {
    const { profile, user } = await getSessionContext();
    if (!profile) throw new UnauthorizedSessionError();
    await requireCreatorDocumentAccess({
      userId: user.id,
      profileId: profile.id,
      ownerOnly: true,
    });
    const { id } = await context.params;
    if (
      !z.string().uuid().safeParse(id).success ||
      !(await deleteCreatorDocument(profile.id, id))
    ) {
      return NextResponse.json(
        { error: 'Document unavailable' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    return new Response(null, { status: 204, headers: NO_STORE_HEADERS });
  } catch (error) {
    if (isUnauthorizedSessionError(error))
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    await captureError('Private document deletion failed', error, {
      route: '/api/library/documents/[id]',
      method: 'DELETE',
    });
    return NextResponse.json(
      { error: 'Could not delete document' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
