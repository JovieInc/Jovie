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
import { websitePath } from '@/lib/profile/social-link-limits';
import {
  applyRateLimiting,
  computeLinkVersioning,
  enforceLinksMutationAccess,
  validateLinkStatePayload,
} from './route.shared';

export async function PATCH(req: Request) {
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
        route: 'PATCH /api/dashboard/social-links',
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
          creatorProfileId: socialLinks.creatorProfileId,
          platform: socialLinks.platform,
          platformType: socialLinks.platformType,
          url: socialLinks.url,
          sortOrder: socialLinks.sortOrder,
          displayText: socialLinks.displayText,
          state: socialLinks.state,
          confidence: socialLinks.confidence,
          sourcePlatform: socialLinks.sourcePlatform,
          sourceType: socialLinks.sourceType,
          evidence: socialLinks.evidence,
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

      const { displayText } = validationResult.data;
      if (displayText !== undefined) {
        if (
          action !== 'accept' ||
          link.platform !== 'website' ||
          !websitePath(link.url) ||
          link.state !== 'active'
        ) {
          return NextResponse.json(
            { error: 'Select an active website.' },
            { status: 400, headers: combinedHeaders }
          );
        }
        const [updated] = await tx
          .update(socialLinks)
          .set({
            displayText,
            version: versioning.nextVersion,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(socialLinks.id, link.id),
              eq(socialLinks.creatorProfileId, profileId),
              eq(socialLinks.version, versioning.currentVersion)
            )
          )
          .returning({ version: socialLinks.version });
        if (!updated)
          return NextResponse.json(
            { error: 'This link changed. Refresh and try again.' },
            { status: 409, headers: combinedHeaders }
          );
        await invalidateSocialLinksCache(profileId, profile.usernameNormalized);
        return NextResponse.json(
          { ok: true, version: updated.version },
          { headers: combinedHeaders }
        );
      }

      if (action === 'accept') {
        const updatedRows = await tx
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

        await syncPrimaryMusicUrlsFromSocialLinks(tx, profileId);
        await invalidateSocialLinksCache(profileId, profile.usernameNormalized);

        const parsedConfidence =
          typeof link.confidence === 'number'
            ? link.confidence
            : Number.parseFloat(String(link.confidence ?? '0'));

        return NextResponse.json(
          {
            ok: true,
            version: versioning.nextVersion,
            link: {
              id: link.id,
              platform: link.platform,
              platformType: link.platformType,
              url: link.url,
              sortOrder: link.sortOrder,
              isActive: true,
              displayText: link.displayText,
              state: 'active',
              confidence: Number.isFinite(parsedConfidence)
                ? parsedConfidence
                : 0,
              sourcePlatform: link.sourcePlatform,
              sourceType: link.sourceType ?? 'ingested',
              evidence: link.evidence,
              version: versioning.nextVersion,
            },
          },
          { status: 200, headers: combinedHeaders }
        );
      }

      if (action === 'dismiss') {
        const updatedRows = await tx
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
      }

      return NextResponse.json(
        { error: 'Invalid action. Must be "accept" or "dismiss".' },
        { status: 400, headers: combinedHeaders }
      );
    });
  } catch (error) {
    captureError('Error updating link state', error, {
      route: '/api/dashboard/social-links',
      action: 'patch',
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
