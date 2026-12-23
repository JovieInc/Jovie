/**
 * Create a kit (JOV-17677): an empty Work collection that elements are
 * imported into and whose shots the artboard reviews.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { createKit } from '@/lib/kits/kit-library.server';
import { kitRouteAccess } from '@/lib/kits/kit-route-access';

export const runtime = 'nodejs';

const bodySchema = z
  .object({ name: z.string().trim().min(1).max(120) })
  .strict();

export const POST = defineRoute(
  {
    route: '/api/kits',
    access: kitRouteAccess(),
    errorMessage: 'Kit was not created',
    body: {
      schema: bodySchema,
      invalidBody: () => ({ error: 'Name the kit' }),
    },
  },
  async ({ auth, body, responseHeaders }) => {
    const kit = await createKit({
      profileId: auth.profileId,
      actorUserId: auth.userId,
      name: body.name,
    });
    return NextResponse.json(kit, { status: 201, headers: responseHeaders });
  }
);
