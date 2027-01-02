import { profileVisitorBlocker } from '@/lib/profile/visitor-link';
import 'server-only';

import { and, desc, sql as drizzleSql, eq, inArray } from 'drizzle-orm';
import type {
  ProfilesWorkspaceData,
  ProfileWorkspaceSurfaceRow,
} from '@/components/features/presence/types';
import { db } from '@/lib/db';
import { dspArtistMatches } from '@/lib/db/schema/dsp-enrichment';
import { socialAccounts, socialLinks } from '@/lib/db/schema/links';
import {
  profileSearchProviderHealth,
  profileSearchQueries,
  profileSearchResults,
  profileSearchRuns,
} from '@/lib/db/schema/profile-search';
import {
  profileSurfaceMonitoringPreferences,
  profileSurfaceSources,
  profileSurfaces,
} from '@/lib/db/schema/profile-surfaces';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { getDspDisplayName } from '@/lib/dsp-registry';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';
import { publicEnv } from '@/lib/env-public';
import { resolveProfileSearchMarket } from '@/lib/profile-search/market';
import {
  type ProfileQualificationStatus,
  type ProfileSurfaceKind,
  redactLockedRank,
  selectAdditionalMonitoredSurfaceIds,
  selectCanonicalProfileSurfaces,
} from '@/lib/profile-surfaces/contracts';
import { identityEvidenceFor } from '@/lib/profile-surfaces/identity-evidence';
import {
  findSurfaceDspMatch,
  resolveIdentityPhoto,
} from '@/lib/profile-surfaces/presence-identity';
import { reconcileProfileSurfaces } from '@/lib/profile-surfaces/reconciliation';
import { resolvePresenceRemovalTarget } from '@/lib/profile-surfaces/removal-target';
import { resolveSocialShortcutPlatforms } from '@/lib/social/shortcut-platforms';
import { loadPresenceRemovalLinks } from './removal-data';

export type {
  PresenceSignal,
  ProfilesWorkspaceData,
  ProfilesWorkspaceFilter,
  ProfileWorkspaceConnectorRow,
  ProfileWorkspaceRow,
  ProfileWorkspaceSurfaceRow,
} from '@/components/features/presence/types';

async function ensureWorkspaceSeeded(input: {
  readonly profileId: string;
  readonly databaseUserId: string;
  readonly monitoringLimit: number | null;
}) {
  await reconcileProfileSurfaces(input.profileId);
  const [profile, surfaces, existingPreferences] = await Promise.all([
    db
      .select({
        displayName: creatorProfiles.displayName,
        location: creatorProfiles.location,
      })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, input.profileId))
      .limit(1)
      .then(rows => rows[0] ?? null),
    db
      .select({
        id: profileSurfaces.id,
        kind: profileSurfaces.kind,
        platform: profileSurfaces.platform,
        qualificationStatus: profileSurfaces.qualificationStatus,
        isOfficial: profileSurfaces.isOfficial,
      })
      .from(profileSurfaces)
      .where(
        and(
          eq(profileSurfaces.creatorProfileId, input.profileId),
          eq(profileSurfaces.availability, 'eligible'),
          drizzleSql`${profileSurfaces.retiredAt} IS NULL`
        )
      ),
    db
      .select({
        surfaceId: profileSurfaceMonitoringPreferences.surfaceId,
        state: profileSurfaceMonitoringPreferences.state,
      })
      .from(profileSurfaceMonitoringPreferences)
      .where(
        and(
          eq(profileSurfaceMonitoringPreferences.userId, input.databaseUserId),
          eq(
            profileSurfaceMonitoringPreferences.creatorProfileId,
            input.profileId
          )
        )
      ),
  ]);
  if (!profile?.displayName) return;

  const selectedIds = selectAdditionalMonitoredSurfaceIds(
    surfaces.map(surface => ({
      ...surface,
      kind: surface.kind as ProfileSurfaceKind,
      qualificationStatus:
        surface.qualificationStatus as ProfileQualificationStatus,
    })),
    existingPreferences,
    input.monitoringLimit
  );
  if (selectedIds.length > 0) {
    await db
      .insert(profileSurfaceMonitoringPreferences)
      .values(
        selectedIds.map(surfaceId => ({
          userId: input.databaseUserId,
          creatorProfileId: input.profileId,
          surfaceId,
        }))
      )
      .onConflictDoNothing();
  }

  await Promise.all([
    db
      .insert(profileSearchQueries)
      .values({
        creatorProfileId: input.profileId,
        queryText: profile.displayName.trim(),
        market: resolveProfileSearchMarket(profile.location),
      })
      .onConflictDoUpdate({
        target: [
          profileSearchQueries.creatorProfileId,
          profileSearchQueries.provider,
        ],
        set: {
          queryText: profile.displayName.trim(),
          market: resolveProfileSearchMarket(profile.location),
          updatedAt: new Date(),
        },
      }),
    db
      .insert(profileSearchProviderHealth)
      .values({ provider: 'google_serpapi', enabled: false })
      .onConflictDoNothing(),
  ]);
}

export async function loadProfilesWorkspaceData(input: {
  readonly clerkUserId: string;
  readonly databaseUserId: string;
  readonly profileId: string;
}): Promise<ProfilesWorkspaceData> {
  const entitlements = await getCurrentUserEntitlements();
  const monitoringLimit = entitlements.profileMonitoringLimit;
  await ensureWorkspaceSeeded({
    profileId: input.profileId,
    databaseUserId: input.databaseUserId,
    monitoringLimit,
  });

  const [profileRows, storedSurfaces, preferences, providerHealth, latestRuns] =
    await Promise.all([
      db
        .select({
          id: creatorProfiles.id,
          usernameNormalized: creatorProfiles.usernameNormalized,
          settings: creatorProfiles.settings,
          username: creatorProfiles.username,
          displayName: creatorProfiles.displayName,
          avatarUrl: creatorProfiles.avatarUrl,
          isPublic: creatorProfiles.isPublic,
        })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.id, input.profileId))
        .limit(1),
      db
        .select()
        .from(profileSurfaces)
        .where(
          and(
            eq(profileSurfaces.creatorProfileId, input.profileId),
            drizzleSql`${profileSurfaces.retiredAt} IS NULL`
          )
        ),
      db
        .select({
          surfaceId: profileSurfaceMonitoringPreferences.surfaceId,
          state: profileSurfaceMonitoringPreferences.state,
        })
        .from(profileSurfaceMonitoringPreferences)
        .where(
          and(
            eq(
              profileSurfaceMonitoringPreferences.userId,
              input.databaseUserId
            ),
            eq(
              profileSurfaceMonitoringPreferences.creatorProfileId,
              input.profileId
            )
          )
        ),
      db
        .select({ enabled: profileSearchProviderHealth.enabled })
        .from(profileSearchProviderHealth)
        .where(eq(profileSearchProviderHealth.provider, 'google_serpapi'))
        .limit(1),
      db
        .select({
          id: profileSearchRuns.id,
          fetchedAt: profileSearchRuns.fetchedAt,
        })
        .from(profileSearchRuns)
        .innerJoin(
          profileSearchQueries,
          eq(profileSearchQueries.id, profileSearchRuns.queryId)
        )
        .where(
          and(
            eq(profileSearchQueries.creatorProfileId, input.profileId),
            eq(profileSearchRuns.state, 'succeeded')
          )
        )
        .orderBy(desc(profileSearchRuns.fetchedAt))
        .limit(2),
    ]);

  const surfaces = selectCanonicalProfileSurfaces(
    storedSurfaces,
    new URL(
      `/${encodeURIComponent(profileRows[0]?.username ?? '')}`,
      publicEnv.NEXT_PUBLIC_PROFILE_URL
    ).toString()
  );

  const latestRun = latestRuns[0] ?? null;
  const previousRun = latestRuns[1] ?? null;
  const runIds = [latestRun?.id, previousRun?.id].filter((id): id is string =>
    Boolean(id)
  );
  const rankRows =
    runIds.length === 0
      ? []
      : await db
          .select({
            runId: profileSearchResults.runId,
            surfaceId: profileSearchResults.surfaceId,
            position: profileSearchResults.position,
            classification: profileSearchResults.classification,
          })
          .from(profileSearchResults)
          .where(inArray(profileSearchResults.runId, runIds));

  const preferenceBySurface = new Map(
    preferences.map(preference => [preference.surfaceId, preference.state])
  );
  const rankFor = (surfaceId: string, runId: string | undefined) =>
    rankRows.find(row => row.runId === runId && row.surfaceId === surfaceId)
      ?.position ?? null;
  const activeExternalIds = new Set(
    preferences
      .filter(preference => preference.state === 'active')
      .map(preference => preference.surfaceId)
  );
  const surfaceIds = surfaces.map(surface => surface.id);
  const sourceRows =
    surfaceIds.length === 0
      ? []
      : await db
          .select({
            surfaceId: profileSurfaceSources.surfaceId,
            sourceType: profileSurfaceSources.sourceType,
            sourceRefId: profileSurfaceSources.sourceRefId,
          })
          .from(profileSurfaceSources)
          .where(
            and(
              inArray(profileSurfaceSources.surfaceId, surfaceIds),
              eq(profileSurfaceSources.isLive, true)
            )
          );
  const removalLinks = await loadPresenceRemovalLinks(
    input.profileId,
    input.clerkUserId
  );
  const sourceTypesBySurface = new Map<string, Set<string>>();
  for (const source of sourceRows) {
    const sourceTypes = sourceTypesBySurface.get(source.surfaceId) ?? new Set();
    sourceTypes.add(source.sourceType);
    sourceTypesBySurface.set(source.surfaceId, sourceTypes);
  }
  const sourceCountBySurface = new Map<string, number>();
  for (const source of sourceRows) {
    sourceCountBySurface.set(
      source.surfaceId,
      (sourceCountBySurface.get(source.surfaceId) ?? 0) + 1
    );
  }
  const socialSourceIds = new Set(
    sourceRows
      .filter(row => row.sourceType === 'social_link')
      .map(row => row.surfaceId)
  );
  const dspMatches = await db
    .select({
      providerId: dspArtistMatches.providerId,
      externalArtistId: dspArtistMatches.externalArtistId,
      externalArtistUrl: dspArtistMatches.externalArtistUrl,
      externalArtistName: dspArtistMatches.externalArtistName,
      externalArtistImageUrl: dspArtistMatches.externalArtistImageUrl,
      matchSource: dspArtistMatches.matchSource,
      updatedAt: dspArtistMatches.updatedAt,
    })
    .from(dspArtistMatches)
    .where(
      and(
        eq(dspArtistMatches.creatorProfileId, input.profileId),
        inArray(dspArtistMatches.status, ['confirmed', 'auto_confirmed'])
      )
    );
  const [accounts, links] = await Promise.all([
    db
      .select({
        platform: socialAccounts.platform,
        handle: socialAccounts.handle,
        url: socialAccounts.url,
      })
      .from(socialAccounts)
      .where(
        and(
          eq(socialAccounts.creatorProfileId, input.profileId),
          eq(socialAccounts.status, 'confirmed')
        )
      ),
    db
      .select({
        platform: socialLinks.platform,
        url: socialLinks.url,
        state: socialLinks.state,
        isActive: socialLinks.isActive,
        sourcePlatform: socialLinks.sourcePlatform,
        evidence: socialLinks.evidence,
      })
      .from(socialLinks)
      .where(eq(socialLinks.creatorProfileId, input.profileId)),
  ]);
  const explain = identityEvidenceFor(
    accounts,
    links,
    profileRows[0]?.displayName ?? null
  );
  const blocker = profileVisitorBlocker(profileRows[0]);
  const surfaceRows: ProfileWorkspaceSurfaceRow[] = surfaces.map(surface => {
    const rank = rankFor(surface.id, latestRun?.id);
    const preference = preferenceBySurface.get(surface.id);
    const locked = surface.kind !== 'jovie' && !preference;
    const monitoringState =
      surface.availability !== 'eligible'
        ? 'unavailable'
        : surface.kind === 'jovie' || preference === 'active'
          ? 'active'
          : preference === 'paused'
            ? 'paused'
            : 'locked';
    const evidence = explain(surface, sourceTypesBySurface.get(surface.id));
    const qualificationStatus = evidence.settled
      ? 'qualified'
      : (surface.qualificationStatus as ProfileQualificationStatus);
    const dspMatch = findSurfaceDspMatch(surface, dspMatches);
    const observedAt =
      surface.lastObservedAt?.toISOString() ??
      dspMatch?.updatedAt?.toISOString() ??
      null;
    const trackedUrl =
      !blocker &&
      surface.kind === 'social' &&
      socialSourceIds.has(surface.id) &&
      resolveSocialShortcutPlatforms(surface.platform) &&
      profileRows[0]?.username
        ? new URL(
            `/${encodeURIComponent(profileRows[0].username)}/s/${encodeURIComponent(surface.platform)}`,
            publicEnv.NEXT_PUBLIC_PROFILE_URL
          ).toString()
        : null;
    return {
      id: surface.id,
      rowType: 'surface',
      kind: surface.kind as ProfileSurfaceKind,
      platform: surface.platform,
      label:
        dspMatch?.externalArtistName ||
        surface.displayName ||
        getDspDisplayName(surface.platform) ||
        surface.platform
          .replaceAll('_', ' ')
          .replaceAll(/\b\w/g, letter => letter.toUpperCase()),
      handle: surface.handle === surface.displayName ? null : surface.handle,
      visitorBlocker: surface.kind === 'jovie' ? blocker : null,
      url: surface.kind === 'jovie' && blocker ? blocker.href : surface.url,
      trackedUrl,
      removalTarget: resolvePresenceRemovalTarget(
        surface,
        input.profileId,
        sourceRows,
        removalLinks
      ),
      qualificationStatus,
      isOfficial: surface.isOfficial,
      monitoringState,
      rank: redactLockedRank(locked, rank),
      previousRank: redactLockedRank(
        locked,
        rankFor(surface.id, previousRun?.id)
      ),
      lastObservedAt: observedAt,
      linksOut:
        surface.kind === 'social' || surface.kind === 'website'
          ? socialSourceIds.has(surface.id)
          : undefined,
      identityEvidence: {
        ...evidence,
        sourceCount: sourceCountBySurface.get(surface.id) ?? 0,
        sourceTypes: [...(sourceTypesBySurface.get(surface.id) ?? [])].sort(),
        confidence:
          surface.identityConfidence === null
            ? null
            : Number(surface.identityConfidence),
      },
      identityPhoto: resolveIdentityPhoto({
        kind: surface.kind,
        artistAvatarUrl: profileRows[0]?.avatarUrl ?? null,
        connectorImageUrl: dspMatch?.externalArtistImageUrl ?? null,
        connectorMatchSource: dspMatch?.matchSource ?? null,
        metadata: surface.metadata,
        observedAt,
      }),
    };
  });
  const qualifiedResults = rankRows.filter(
    row =>
      row.runId === latestRun?.id &&
      ['owned', 'aligned', 'qualified'].includes(row.classification)
  ).length;
  const currentResults = rankRows.filter(row => row.runId === latestRun?.id);

  return {
    profileId: input.profileId,
    artist: {
      name:
        profileRows[0]?.displayName?.trim() || profileRows[0]?.username || '',
      username: profileRows[0]?.username ?? '',
      avatarUrl: profileRows[0]?.avatarUrl ?? null,
      isPublic: !blocker,
    },
    rows: surfaceRows,
    monitoringLimit,
    monitoredCount: activeExternalIds.size,
    qualifiedShare:
      currentResults.length === 0
        ? null
        : qualifiedResults / currentResults.length,
    bestJovieRank: surfaceRows.find(row => row.kind === 'jovie')?.rank ?? null,
    lastObservedAt: latestRun?.fetchedAt?.toISOString() ?? null,
    providerAvailable: providerHealth[0]?.enabled === true,
  };
}
