import { NextResponse } from 'next/server';
import {
  getSessionContext,
  isUnauthorizedSessionError,
  UnauthorizedSessionError,
} from '@/lib/auth/session';
import { requireCreatorDocumentAccess } from '@/lib/creator-documents/access';
import { saveIdeaInputSchema } from '@/lib/creator-documents/domain';
import { CatalogSelectionUnavailable } from '@/lib/db/creator-documents/catalog-promotion';
import { loadFirstLibraryDocumentPage } from '@/lib/db/creator-documents/library-page';
import {
  CreatorDocumentReleaseUnavailableError,
  captureCreatorIdea,
  listCreatorDocuments,
} from '@/lib/db/creator-documents/store';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const { profile, user } = await getSessionContext();
    if (!profile) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    const canDelete = await requireCreatorDocumentAccess({
      userId: user.id,
      profileId: profile.id,
    });
    const cursor = new URL(request.url).searchParams.get('cursor');
    const page = cursor
      ? await listCreatorDocuments(profile.id, { cursor })
      : await loadFirstLibraryDocumentPage(profile.id, user.id);
    return NextResponse.json(
      canDelete
        ? {
            ...page,
            documents: page.documents.map(doc => ({ ...doc, canDelete })),
          }
        : page,
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    if (isUnauthorizedSessionError(error)) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    await captureError('Private creator documents load failed', error, {
      route: '/api/library/documents',
      method: 'GET',
    });
    return NextResponse.json(
      { error: 'Unable to load documents' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  try {
    const { profile, user } = await getSessionContext();
    if (!profile) throw new UnauthorizedSessionError();
    await requireCreatorDocumentAccess({
      userId: user.id,
      profileId: profile.id,
    });
    const parsed = saveIdeaInputSchema.safeParse(
      await request.json().catch(() => undefined)
    );
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Enter a title and idea before saving' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    if (parsed.data.catalogSelection) {
      await requireCreatorDocumentAccess({
        userId: user.id,
        profileId: profile.id,
        ownerOnly: true,
      });
    }
    const saved = await captureCreatorIdea({
      ...parsed.data,
      creatorProfileId: profile.id,
      userId: user!.id,
    });
    return NextResponse.json(saved, {
      status: saved.deduplicated ? 200 : 201,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    if (isUnauthorizedSessionError(error)) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    if (error instanceof CatalogSelectionUnavailable) {
      return NextResponse.json(
        { error: 'Selected work is unavailable' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    if (error instanceof CreatorDocumentReleaseUnavailableError) {
      return NextResponse.json(
        { error: error.message },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }
    await captureError('Private creator idea save failed', error, {
      route: '/api/library/documents',
      method: 'POST',
    });
    return NextResponse.json(
      { error: 'Idea was not saved' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
