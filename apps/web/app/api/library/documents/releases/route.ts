import { z } from 'zod';
import { type AccessPolicy, defineRoute } from '@/lib/api/route-pipeline';
import {
  getSessionContext,
  isUnauthorizedSessionError,
} from '@/lib/auth/session';
import { requireCreatorDocumentAccess } from '@/lib/creator-documents/access';
import {
  listCreatorDocumentReleases,
  listReleaseDocuments,
  setCreatorDocumentRelease,
} from '@/lib/db/creator-documents/store';

export const runtime = 'nodejs';

const uuid = z.string().uuid();
const attachment = z.object({ documentId: uuid, releaseId: uuid.nullable() });

const access: AccessPolicy<{ profileId: string }> = {
  name: 'creator-document-access',
  async authorize() {
    try {
      const { profile, user } = await getSessionContext({
        requireProfile: true,
      });
      if (!profile) {
        return { ok: false, status: 401, body: { error: 'Unauthorized' } };
      }
      const profileId = profile.id;
      await requireCreatorDocumentAccess({ userId: user.id, profileId });
      return { ok: true, auth: { profileId } };
    } catch (error) {
      if (!isUnauthorizedSessionError(error)) throw error;
      return { ok: false, status: 401, body: { error: 'Unauthorized' } };
    }
  },
};

const config = {
  route: '/api/library/documents/releases',
  access,
  errorMessage: 'Release documents are unavailable',
};

export const GET = defineRoute(
  config,
  async ({ request, auth: { profileId } }) => {
    const releaseId = new URL(request.url).searchParams.get('releaseId');
    if (releaseId === null) {
      return Response.json({
        releases: await listCreatorDocumentReleases(profileId),
      });
    }
    if (!uuid.safeParse(releaseId).success) {
      return Response.json({ error: 'Invalid release' }, { status: 400 });
    }
    return Response.json({
      documents: await listReleaseDocuments(profileId, releaseId),
    });
  }
);

export const PATCH = defineRoute(
  { ...config, body: { schema: attachment, maxBodySize: 4096 } },
  async ({ body, auth: { profileId } }) => {
    const updated = await setCreatorDocumentRelease({
      ...body,
      creatorProfileId: profileId,
    });
    if (!updated) {
      return Response.json(
        { error: 'Document or release is unavailable' },
        { status: 404 }
      );
    }
    return Response.json({ releaseId: body.releaseId });
  }
);
