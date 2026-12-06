import { NextResponse } from 'next/server';
import { z } from 'zod';
import { type AccessPolicy, defineRoute } from '@/lib/api/route-pipeline';
import {
  getSessionContext,
  isUnauthorizedSessionError,
} from '@/lib/auth/session';
import { requireCreatorDocumentAccess } from '@/lib/creator-documents/access';
import {
  listCreatorDocumentHistory,
  restoreCreatorDocumentRevision,
} from '@/lib/db/creator-documents/history';
import { CreatorDocumentConflictError } from '@/lib/db/creator-documents/store';

export const runtime = 'nodejs';

type Context = { readonly params: Promise<{ readonly id: string }> };

const revisionNumber = z.number().int().positive().max(2_147_483_647);
const documentId = z.string().uuid();
const restoreInput = z
  .object({
    expectedRevision: revisionNumber,
    restoreRevision: revisionNumber,
  })
  .refine(input => input.restoreRevision <= input.expectedRevision);

const unauthorized = {
  ok: false,
  status: 401,
  body: { error: 'Unauthorized' },
} as const;

const access: AccessPolicy<{ creatorProfileId: string; userId: string }> = {
  name: 'creator-profile',
  async authorize() {
    try {
      const { user, profile } = await getSessionContext({
        requireProfile: true,
      });
      if (!profile) return unauthorized;
      await requireCreatorDocumentAccess({
        userId: user.id,
        profileId: profile.id,
      });
      return {
        ok: true,
        auth: { creatorProfileId: profile.id, userId: user.id },
      };
    } catch (error) {
      if (isUnauthorizedSessionError(error)) return unauthorized;
      throw error;
    }
  },
};

const route = '/api/library/documents/[id]/history';

export const GET = defineRoute(
  { route, access, errorMessage: 'Document history could not be loaded' },
  async ({ request, auth }, context: Context) => {
    const id = documentId.safeParse((await context.params).id);
    if (!id.success) {
      return NextResponse.json({ error: 'Invalid document' }, { status: 400 });
    }
    const before = request.nextUrl.searchParams.get('before');
    const cursor = revisionNumber
      .optional()
      .safeParse(before === null ? undefined : Number(before));
    if (!cursor.success) {
      return NextResponse.json(
        { error: 'Invalid revision cursor' },
        { status: 400 }
      );
    }
    return NextResponse.json(
      await listCreatorDocumentHistory({
        creatorProfileId: auth.creatorProfileId,
        documentId: id.data,
        beforeRevision: cursor.data,
      })
    );
  }
);

export const POST = defineRoute(
  {
    route,
    access,
    errorMessage: 'Version could not be restored',
    body: {
      schema: restoreInput,
      invalidBody: () => ({ error: 'Invalid revision to restore' }),
    },
  },
  async ({ auth, body }, context: Context) => {
    const id = documentId.safeParse((await context.params).id);
    if (!id.success) {
      return NextResponse.json({ error: 'Invalid document' }, { status: 400 });
    }
    try {
      const result = await restoreCreatorDocumentRevision({
        ...body,
        ...auth,
        documentId: id.data,
      });
      return result
        ? NextResponse.json(result)
        : NextResponse.json({ error: 'Revision unavailable' }, { status: 404 });
    } catch (error) {
      if (
        error instanceof CreatorDocumentConflictError &&
        error.code === 'revision_conflict'
      ) {
        return NextResponse.json({ error: error.message }, { status: 409 });
      }
      throw error;
    }
  }
);
