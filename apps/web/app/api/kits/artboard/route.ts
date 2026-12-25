/**
 * Kit artboard (JOV-17677): the artboard view of one kit's collection in Work.
 *
 * GET opens the board (creating revision 1 on first open) with the kit's
 * pinned elements and kept shots. POST applies one typed edit against an
 * expected revision; keep records the shot's provenance in the same commit.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import {
  editKitArtboard,
  openKitArtboard,
} from '@/lib/kits/kit-artboard.server';
import { readKitCollection } from '@/lib/kits/kit-library.server';
import { kitRefusal, kitRouteAccess } from '@/lib/kits/kit-route-access';

export const runtime = 'nodejs';

const ROUTE = '/api/kits/artboard';

const editBodySchema = z
  .object({ kitId: z.uuid(), edit: z.unknown() })
  .strict();

export const GET = defineRoute(
  {
    route: ROUTE,
    access: kitRouteAccess(),
    errorMessage: 'Unable to open the artboard',
  },
  async ({ request, auth, responseHeaders }) => {
    const kitId = z
      .uuid()
      .safeParse(new URL(request.url).searchParams.get('kitId'));
    if (!kitId.success) {
      return NextResponse.json(
        { error: 'Choose a kit' },
        { status: 400, headers: responseHeaders }
      );
    }
    try {
      const [board, collection] = await Promise.all([
        openKitArtboard({
          profileId: auth.profileId,
          actorUserId: auth.userId,
          kitId: kitId.data,
        }),
        readKitCollection(auth.profileId, kitId.data),
      ]);
      return NextResponse.json(
        { board, collection },
        { headers: responseHeaders }
      );
    } catch (error) {
      return kitRefusal(error, responseHeaders);
    }
  }
);

export const POST = defineRoute(
  {
    route: ROUTE,
    access: kitRouteAccess(),
    errorMessage: 'That edit was not saved',
    body: {
      schema: editBodySchema,
      invalidBody: () => ({ error: 'That edit is not allowed.' }),
    },
  },
  async ({ auth, body, responseHeaders }) => {
    try {
      const board = await editKitArtboard({
        profileId: auth.profileId,
        actorUserId: auth.userId,
        kitId: body.kitId,
        edit: body.edit,
      });
      return NextResponse.json({ board }, { headers: responseHeaders });
    } catch (error) {
      return kitRefusal(error, responseHeaders);
    }
  }
);
