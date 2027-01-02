import 'server-only';

import { and, desc, eq } from 'drizzle-orm';
import { getProfileUrl } from '@/constants/domains';
import { db } from '@/lib/db';
import { linkJoins } from '@/lib/db/queries/analytics';
import {
  type AudienceSourceLink,
  audienceSourceGroups,
  audienceSourceLinks,
} from '@/lib/db/schema/analytics';
import { socialLinks } from '@/lib/db/schema/links';
import { captureError } from '@/lib/error-tracking';
import { loadReleaseMatrixForProfile } from '@/lib/releases/release-matrix-loader';
import type { ReleaseProfileContext } from '@/lib/releases/release-types';
import { isScreenCertAppShellFixtureProfile } from '@/lib/screen-cert/app-shell-fixture-gate';
import { SCREEN_CERT_LINKS_FIXTURE } from './_lib/screen-cert-fixture';
import {
  buildProfileLinkRow,
  buildReleaseLinkRow,
  buildSocialLinkRow,
  buildSourceLinkRow,
  type LinkRow,
} from './links-model';

export interface LinksWorkspaceData {
  readonly rows: LinkRow[];
  readonly loadFailed: boolean;
}

/**
 * Composes the Links workspace: canonical smart links derived from the
 * profile's entity graph plus stored trackable short links. Each loader fails
 * soft — a degraded source drops that family rather than the whole page.
 */
export async function loadLinksWorkspaceData(input: {
  readonly profileId: string;
  readonly profilePublic: boolean;
  readonly profileHandle: string;
  readonly profileTitle: string;
  readonly releaseProfileContext: ReleaseProfileContext;
  readonly route: string;
}): Promise<LinksWorkspaceData> {
  const { profileId, profileHandle, profileTitle, route } = input;

  // Screen-cert / PR visual fixture (JOV-16085): serve typed rows for the
  // reserved capture profile under noop DB. Exact profile id +
  // isRenderFixtureEnabled() — never widens to real traffic.
  if (isScreenCertAppShellFixtureProfile(profileId)) {
    return {
      rows: [...SCREEN_CERT_LINKS_FIXTURE],
      loadFailed: false,
    };
  }

  if (!input.profilePublic) return { rows: [], loadFailed: false };
  const profileUrl = getProfileUrl(profileHandle);
  let loadFailed = false;
  let socialLoadFailed = false;

  const sourceLinkRowsPromise = db
    .select({
      link: audienceSourceLinks,
      groupName: audienceSourceGroups.name,
    })
    .from(audienceSourceLinks)
    .leftJoin(
      audienceSourceGroups,
      eq(audienceSourceLinks.sourceGroupId, audienceSourceGroups.id)
    )
    .where(eq(audienceSourceLinks.creatorProfileId, profileId))
    .orderBy(desc(audienceSourceLinks.createdAt))
    .limit(200)
    .catch(error => {
      loadFailed = true;
      void captureError('Links workspace source links load failed', error, {
        route,
        profileId,
      });
      return [] as Array<{
        link: AudienceSourceLink;
        groupName: string | null;
      }>;
    });

  // Its own query, so a failed count hides the count and never the links.
  const linkJoinsPromise = linkJoins(profileId).catch(error => {
    void captureError('Links workspace fan counts load failed', error, {
      route,
      profileId,
    });
    return null;
  });

  const socialLinkRowsPromise = db
    .select()
    .from(socialLinks)
    .where(
      and(
        eq(socialLinks.creatorProfileId, profileId),
        eq(socialLinks.state, 'active'),
        eq(socialLinks.isActive, true)
      )
    )
    .orderBy(desc(socialLinks.createdAt))
    .limit(200)
    .catch(error => {
      loadFailed = true;
      socialLoadFailed = true;
      void captureError('Links workspace social links load failed', error, {
        route,
        profileId,
      });
      return [] as Array<typeof socialLinks.$inferSelect>;
    });

  const releasesPromise = loadReleaseMatrixForProfile(
    input.releaseProfileContext
  ).catch(error => {
    loadFailed = true;
    void captureError('Links workspace releases load failed', error, {
      route,
      profileId,
    });
    return [] as Awaited<ReturnType<typeof loadReleaseMatrixForProfile>>;
  });

  const [sourceLinkRows, joins, socialLinkRows, releases] = await Promise.all([
    sourceLinkRowsPromise,
    linkJoinsPromise,
    socialLinkRowsPromise,
    releasesPromise,
  ]);

  const profileClickTotal = socialLoadFailed
    ? null
    : socialLinkRows.reduce((total, link) => total + (link.clicks ?? 0), 0);

  const rows: LinkRow[] = [
    buildProfileLinkRow({
      handle: profileHandle,
      title: profileTitle,
      clicks: profileClickTotal,
    }),
    ...releases
      .filter(release => release.isPublicLink)
      .map(buildReleaseLinkRow),
    ...sourceLinkRows
      .filter(
        ({ link }) =>
          link.destinationKind !== 'release' ||
          releases.some(
            release => release.id === link.destinationId && release.isPublicLink
          )
      )
      .map(({ link, groupName }) =>
        buildSourceLinkRow(
          link,
          groupName,
          joins ? (joins.get(link.id) ?? 0) : undefined
        )
      ),
    ...socialLinkRows.map(link => buildSocialLinkRow({ link, profileUrl })),
  ];

  return { rows, loadFailed };
}
