/**
 * Make canon (JOV-17677): promote a kept shot, or a crop of it, to the next
 * locked version of a kit element and pin it in the shot's kit.
 */

import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { defineRoute } from '@/lib/api/route-pipeline';
import { regionRectSchema } from '@/lib/artboards/kit-board';
import { db } from '@/lib/db';
import { keptShots } from '@/lib/db/schema/kit-library';
import { assetVersions } from '@/lib/db/schema/library-version-stacks';
import {
  canonRefFromKeptShot,
  writeKitManifest,
} from '@/lib/kits/kit-blob.server';
import { makeCanon } from '@/lib/kits/kit-elements.server';
import { KitLibraryError } from '@/lib/kits/kit-library.server';
import { kitRefusal, kitRouteAccess } from '@/lib/kits/kit-route-access';

export const runtime = 'nodejs';

const bodySchema = z
  .object({
    keptShotId: z.uuid(),
    elementId: z.uuid(),
    crop: regionRectSchema.nullable().default(null),
  })
  .strict();

export const POST = defineRoute(
  {
    route: '/api/kits/make-canon',
    access: kitRouteAccess(),
    errorMessage: 'Make canon did not finish',
    body: {
      schema: bodySchema,
      invalidBody: () => ({ error: 'Choose a kept shot and an element' }),
    },
  },
  async ({ auth, body, responseHeaders }) => {
    try {
      const [kept] = await db
        .select({
          storageUrl: assetVersions.storageUrl,
          checksumSha256: assetVersions.checksumSha256,
        })
        .from(keptShots)
        .innerJoin(
          assetVersions,
          eq(assetVersions.id, keptShots.assetVersionId)
        )
        .where(
          and(
            eq(keptShots.id, body.keptShotId),
            eq(keptShots.creatorProfileId, auth.profileId)
          )
        )
        .limit(1);
      if (!kept)
        throw new KitLibraryError('kept_shot_not_found', 'Kept shot not found');
      const ref = await canonRefFromKeptShot({
        profileId: auth.profileId,
        keptShot: kept,
        crop: body.crop,
      });
      const result = await makeCanon(
        {
          profileId: auth.profileId,
          actorUserId: auth.userId,
          keptShotId: body.keptShotId,
          elementId: body.elementId,
          ref,
          crop: body.crop,
        },
        writeKitManifest
      );
      return NextResponse.json(result, {
        status: 201,
        headers: responseHeaders,
      });
    } catch (error) {
      return kitRefusal(error, responseHeaders);
    }
  }
);
