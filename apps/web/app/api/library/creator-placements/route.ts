import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  type SignedInRouteInput,
  signedInAccess,
} from '@/lib/api/signed-in-access';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { db } from '@/lib/db';
import {
  importThematicPlacements,
  loadReleaseVideoPlacements,
  PlacementImportError,
  previewThematicPlacementImport,
} from '@/lib/library/creator-placements/store.server';
import {
  MAX_THEMATIC_CSV_BYTES,
  ThematicCsvError,
} from '@/lib/library/creator-placements/thematic-csv';

export const runtime = 'nodejs';

const ROUTE = '/api/library/creator-placements';

const csvText = z.string().min(1).max(MAX_THEMATIC_CSV_BYTES);
const mutationSchema = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('preview'),
    creatorProfileId: z.string().uuid(),
    csvText,
  }),
  z.strictObject({
    mode: z.literal('import'),
    creatorProfileId: z.string().uuid(),
    csvText,
    observedAt: z.string().datetime({ offset: true }),
    mappings: z
      .record(z.string().min(1).max(600), z.string().uuid())
      .refine(value => Object.keys(value).length <= 5_000),
  }),
]);
type PlacementMutation = z.infer<typeof mutationSchema>;

const querySchema = z.object({
  creatorProfileId: z.string().uuid(),
  releaseId: z.string().uuid(),
});

async function canManage(userId: string, creatorProfileId: string) {
  return (await getExactProfileAccess(db, userId, creatorProfileId)).ok;
}

export const GET = defineRoute(
  { route: ROUTE, access: signedInAccess() },
  async ({ request, auth }: SignedInRouteInput) => {
    const { searchParams } = new URL(request.url);
    const query = querySchema.safeParse({
      creatorProfileId: searchParams.get('creatorProfileId'),
      releaseId: searchParams.get('releaseId'),
    });
    if (!query.success) {
      return NextResponse.json({ error: 'Invalid query' }, { status: 400 });
    }
    if (!(await canManage(auth.userId, query.data.creatorProfileId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const placements = await loadReleaseVideoPlacements(query.data);
    if (!placements) {
      return NextResponse.json({ error: 'Release not found' }, { status: 404 });
    }
    return NextResponse.json({ placements });
  }
);

export const POST = defineRoute(
  {
    route: ROUTE,
    access: signedInAccess(),
    body: {
      schema: mutationSchema,
      maxBodySize: MAX_THEMATIC_CSV_BYTES + 512 * 1024,
      redactParseErrors: true,
    },
  },
  async ({ auth, body }: SignedInRouteInput<PlacementMutation>) => {
    if (!(await canManage(auth.userId, body.creatorProfileId))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    try {
      if (body.mode === 'preview') {
        return NextResponse.json({
          preview: await previewThematicPlacementImport(body),
        });
      }
      return NextResponse.json({
        result: await importThematicPlacements({
          creatorProfileId: body.creatorProfileId,
          actorUserId: auth.userId,
          csvText: body.csvText,
          observedAt: new Date(body.observedAt),
          mappings: body.mappings,
        }),
      });
    } catch (error) {
      if (error instanceof ThematicCsvError) {
        return NextResponse.json({ error: error.message }, { status: 422 });
      }
      if (error instanceof PlacementImportError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.code === 'invalid_mapping' ? 403 : 422 }
        );
      }
      throw error;
    }
  }
);
