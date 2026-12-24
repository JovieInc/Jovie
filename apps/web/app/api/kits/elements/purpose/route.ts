/**
 * One-tap purpose retag for a kit element (JOV-17677). The person's choice is
 * final and auto-tagging never overrides it.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { KIT_IMPORT_PURPOSES } from '@/lib/kits/import-purpose';
import { setKitElementPurpose } from '@/lib/kits/kit-elements.server';
import { kitRefusal, kitRouteAccess } from '@/lib/kits/kit-route-access';

export const runtime = 'nodejs';

const bodySchema = z
  .object({ elementId: z.uuid(), purpose: z.enum(KIT_IMPORT_PURPOSES) })
  .strict();

export const POST = defineRoute(
  {
    route: '/api/kits/elements/purpose',
    access: kitRouteAccess(),
    errorMessage: 'Tag was not saved',
    body: {
      schema: bodySchema,
      invalidBody: () => ({ error: 'Choose a tag' }),
    },
  },
  async ({ auth, body, responseHeaders }) => {
    try {
      const result = await setKitElementPurpose({
        profileId: auth.profileId,
        actorUserId: auth.userId,
        ...body,
      });
      return NextResponse.json(result, { headers: responseHeaders });
    } catch (error) {
      return kitRefusal(error, responseHeaders);
    }
  }
);
