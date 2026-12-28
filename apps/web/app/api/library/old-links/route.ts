import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  type SignedInRouteInput,
  signedInAccess,
} from '@/lib/api/signed-in-access';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { db } from '@/lib/db';
import { MAX_OLD_LINK_CSV_BYTES } from '@/lib/library/old-links/old-links';
import { planOldLinks } from '@/lib/library/old-links/store.server';
import { CsvImportError } from '@/lib/utils/csv-import';

export const runtime = 'nodejs';

const ROUTE = '/api/library/old-links';

const requestSchema = z.strictObject({
  creatorProfileId: z.string().uuid(),
  csvText: z.string().min(1).max(MAX_OLD_LINK_CSV_BYTES),
});

/** Plans which Jovie page replaces each old link. Read only. */
export const POST = defineRoute(
  {
    route: ROUTE,
    access: signedInAccess(),
    body: {
      schema: requestSchema,
      maxBodySize: MAX_OLD_LINK_CSV_BYTES + 256 * 1024,
      redactParseErrors: true,
    },
  },
  async ({ auth, body }: SignedInRouteInput<z.infer<typeof requestSchema>>) => {
    const access = await getExactProfileAccess(
      db,
      auth.userId,
      body.creatorProfileId
    );
    if (!access.ok) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    try {
      return NextResponse.json({
        plan: await planOldLinks({ ...body, actorUserId: auth.userId }),
      });
    } catch (error) {
      if (error instanceof CsvImportError) {
        return NextResponse.json({ error: error.message }, { status: 422 });
      }
      throw error;
    }
  }
);
