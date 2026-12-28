import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { withDbSessionTx } from '@/lib/auth/session';
import { invalidateSocialLinksCache } from '@/lib/cache';
import { getAuthenticatedProfile } from '@/lib/db/queries/shared';
import { socialLinks } from '@/lib/db/schema/links';
import { syncPrimaryMusicUrlsFromSocialLinks } from '@/lib/db/social-links-sync';
import { captureError } from '@/lib/error-tracking';
import { NO_STORE_HEADERS } from '@/lib/http/headers';
import { parseJsonBody } from '@/lib/http/parse-json';
import {
  applyRateLimiting,
  computeLinkVersioning,
  enforceLinksMutationAccess,
  validateLinkStatePayload,
} from './route.shared';

export async function DELETE(req: Request) {
  try {
    return await withDbSessionTx(async (tx, clerkUserId) => {
      const { allowed, headers: rateLimitHeaders } =
        await applyRateLimiting(clerkUserId);
      const combinedHeaders = { ...NO_STORE_HEADERS, ...rateLimitHeaders };

      if (!allowed) {
        return NextResponse.json(
          { error: 'Rate limit exceeded. Please try again later.' },
          { status: 429, headers: combinedHeaders }
        );
      }

      const parsedBody = await parseJsonBody<unknown>(req, {
        route: 'DELETE /api/dashboard/social-links',
        headers: combinedHeaders,
      });
      if (!parsedBody.ok) {
        return parsedBody.response;
      }

      const validationResult = validateLinkStatePayload(
        parsedBody.data,
        combinedHeaders
      );
      if (!validationResult.ok) {
        return validationResult.response;
      }

      const { profileId, linkId, action, expectedVersion } =
        validationResult.data;

      // Reject temporary client-side IDs that haven't been persisted yet
      if (linkId.startsWith('temp-')) {
        return NextResponse.json(
          { error: 'Cannot delete a link that has not been saved yet' },
          { status: 400, headers: combinedHeaders }
        );
      }

      const profile = await getAuthenticatedProfile(tx, profileId, clerkUserId);
      if (!profile) {
        return NextResponse.json(
          { error: 'Profile not found' },
          { status: 404, headers: combinedHeaders }
        );
      }
      const accessDenied = await enforceLinksMutationAccess(
        tx,
        profileId,
        clerkUserId,
        combinedHeaders
      );
      if (accessDenied) {
        return accessDenied;
      }

      const [link] = await tx
        .select({
          id: socialLinks.id,
          platform: socialLinks.platform,
          url: socialLinks.url,
          creatorProfileId: socialLinks.creatorProfileId,
          version: socialLinks.version,
        })
        .from(socialLinks)
        .where(
          and(
            eq(socialLinks.id, linkId),
            eq(socialLinks.creatorProfileId, profileId)
          )
        )
        .limit(1);

      if (!link) {
        return NextResponse.json(
          { error: 'Link not found' },
          { status: 404, headers: combinedHeaders }
        );
      }

      const versioning = computeLinkVersioning({
        existingVersions: [link.version],
        expectedVersion,
        headers: combinedHeaders,
        conflictMessage: 'Conflict: Link has been modified by another request',
      });
      if (!versioning.ok) {
        return versioning.response;
      }

      let updatedRows: Array<{ id: string }> = [];
      if (action === 'accept') {
        updatedRows = await tx
          .update(socialLinks)
          .set({
            state: 'active',
            isActive: true,
            version: versioning.nextVersion,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(socialLinks.id, linkId),
              eq(socialLinks.creatorProfileId, profileId),
              eq(socialLinks.version, versioning.currentVersion)
            )
          )
          .returning({ id: socialLinks.id });
      } else if (action === 'dismiss') {
        updatedRows = await tx
          .update(socialLinks)
          .set({
            state: 'rejected',
            isActive: false,
            version: versioning.nextVersion,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(socialLinks.id, linkId),
              eq(socialLinks.creatorProfileId, profileId),
              eq(socialLinks.version, versioning.currentVersion)
            )
          )
          .returning({ id: socialLinks.id });
      }

      if (updatedRows.length === 0) {
        const [currentLink] = await tx
          .select({ version: socialLinks.version })
          .from(socialLinks)
          .where(
            and(
              eq(socialLinks.id, linkId),
              eq(socialLinks.creatorProfileId, profileId)
            )
          )
          .limit(1);
        return NextResponse.json(
          {
            error: 'Conflict: Link has been modified by another request',
            code: 'VERSION_CONFLICT',
            expectedVersion: versioning.currentVersion,
            currentVersion: currentLink?.version,
          },
          { status: 409, headers: combinedHeaders }
        );
      }

      await syncPrimaryMusicUrlsFromSocialLinks(tx, profileId, [link]);
      await invalidateSocialLinksCache(profileId, profile.usernameNormalized);

      return NextResponse.json(
        { ok: true, version: versioning.nextVersion },
        { status: 200, headers: combinedHeaders }
      );
    });
  } catch (error) {
    captureError('Error updating link state', error, {
      route: '/api/dashboard/social-links',
      action: 'delete',
    });
    if (error instanceof Error && error.message === 'Unauthorized') {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
