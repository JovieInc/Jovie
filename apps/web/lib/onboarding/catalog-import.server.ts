import 'server-only';

import { and, eq, isNull } from 'drizzle-orm';
import { withDbSessionTx } from '@/lib/auth/session';
import { invalidateReleaseCaches } from '@/lib/cache/releases';
import type { DbOrTransaction } from '@/lib/db';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { discogReleases } from '@/lib/db/schema/content';
import { type CreatorProfile, creatorProfiles } from '@/lib/db/schema/profiles';
import {
  importReleasesFromSpotify,
  syncReleasesFromSpotify,
} from '@/lib/discography/spotify-import';
import { processDspArtistDiscoveryJobStandalone } from '@/lib/dsp-enrichment/jobs';
import { captureError } from '@/lib/error-tracking';
import { scheduleAfter } from '@/lib/next/schedule-after';
import { trackServerEvent } from '@/lib/server-analytics';
import { readOnboardingCatalogPreview } from './catalog-preview';
import {
  isValueBeforePaywallEnabled,
  savePrivateCatalog,
} from './catalog-preview.server';
import {
  pendingPrivateArtist,
  privateCatalog,
  privateMatchFields,
} from './claim-profile-settings';
import { deriveClaimedOnboardingStateFromMessageRows } from './claimed-state';
import * as privateLinks from './private-artist-links.server';

export { savePrivateCatalog };

const DSP_DISCOVERY_PROVIDERS = [
  'apple_music',
  'deezer',
  'musicbrainz',
] as const;

export interface OnboardingCatalogImportInput {
  readonly profileId: string;
  readonly privateMatch?: boolean;
  readonly spotifyArtistId: string;
  readonly spotifyArtistUrl: string;
  /** App user id that owns the profile (release cache key). */
  readonly userId: string;
}

// When the shared Works already belong to someone else, copy only the
// selected artist's saved preview. Recheck the claim under lock after sync.
async function saveSharedPreview(input: OnboardingCatalogImportInput) {
  const { profileId, userId, spotifyArtistId } = input;
  return withDbSessionTx(
    async tx => {
      const [row] = await tx
        .select({ settings: creatorProfiles.settings })
        .from(creatorProfiles)
        .where(
          and(
            eq(creatorProfiles.id, profileId),
            eq(creatorProfiles.userId, userId),
            eq(creatorProfiles.isClaimed, true),
            eq(creatorProfiles.spotifyId, spotifyArtistId)
          )
        )
        .limit(1)
        .for('update');
      const onboarding = row?.settings?.onboarding;
      if (
        !onboarding ||
        typeof onboarding !== 'object' ||
        !('selectedSpotifyArtistId' in onboarding) ||
        onboarding.selectedSpotifyArtistId !== spotifyArtistId ||
        !('catalogPreview' in onboarding)
      )
        return false;
      const preview = readOnboardingCatalogPreview(onboarding.catalogPreview);
      if (!preview?.releases.length) return false;
      await savePrivateCatalog(
        tx,
        profileId,
        spotifyArtistId,
        preview.releases
      );
      return true;
    },
    { clerkUserId: userId }
  );
}

export async function runOnboardingCatalogImport(
  input: OnboardingCatalogImportInput
): Promise<{ readonly imported: number; readonly total: number }> {
  if (input.privateMatch) return runPrivateImport(input);
  const result = await syncReleasesFromSpotify(input.profileId, {
    includeTracks: true,
  });
  const empty = !result.success && result.releases.length === 0;
  const restored =
    empty &&
    result.total > 0 &&
    result.failed === 0 &&
    result.imported === 0 &&
    result.sharedAlbums === result.total &&
    (await saveSharedPreview(input));
  invalidateReleaseCaches(input.userId, input.profileId);

  if (empty && !restored) {
    await captureError(
      'Onboarding catalog import returned no releases',
      new Error(result.errors.join('; ') || 'unknown import failure'),
      {
        action: 'runOnboardingCatalogImport',
        creatorProfileId: input.profileId,
        spotifyArtistId: input.spotifyArtistId,
      }
    );
    return { imported: 0, total: result.total };
  }

  await trackServerEvent('releases_synced', {
    profileId: input.profileId,
    imported: result.imported,
    source: 'spotify_onboarding_chat',
    isInitialConnect: true,
  });

  try {
    await processDspArtistDiscoveryJobStandalone({
      creatorProfileId: input.profileId,
      spotifyArtistId: input.spotifyArtistId,
      targetProviders: DSP_DISCOVERY_PROVIDERS,
      dedupKey: [
        'inline_dsp_discovery',
        input.profileId,
        input.spotifyArtistId,
        DSP_DISCOVERY_PROVIDERS.join('|'),
      ].join(':'),
    });
  } catch (error) {
    await captureError('Onboarding DSP discovery failed', error, {
      action: 'runOnboardingCatalogImport',
      creatorProfileId: input.profileId,
    });
  }

  return { imported: result.imported, total: result.total };
}

/**
 * Schedule the import after the claim response (Vercel `after()`), so the
 * chat turn stays fast while the catalog lands in the background. The
 * preview already shows the live Spotify catalog in the meantime.
 * Never throws; disabled by the JOV-9758 kill switch.
 */
export function scheduleOnboardingCatalogImport(
  input: OnboardingCatalogImportInput
): boolean {
  if (!isValueBeforePaywallEnabled()) return false;
  scheduleAfter(async () => {
    try {
      await runOnboardingCatalogImport(input);
    } catch (error) {
      if (input.privateMatch) await queuePrivateRetry(input);
      await captureError('Onboarding catalog import failed', error, {
        action: 'scheduleOnboardingCatalogImport',
        creatorProfileId: input.profileId,
      });
    }
  });
  return true;
}

async function lockedMatch(
  tx: DbOrTransaction,
  profileId: string,
  userId: string,
  artistId: string
) {
  const [row] = await tx
    .select()
    .from(creatorProfiles)
    .where(
      and(
        eq(creatorProfiles.id, profileId),
        eq(creatorProfiles.userId, userId),
        eq(creatorProfiles.isClaimed, true),
        isNull(creatorProfiles.spotifyId)
      )
    )
    .limit(1)
    .for('update');
  return row && pendingPrivateArtist(row.settings)?.spotifyArtistId === artistId
    ? row
    : null;
}

// Called only for a signed-in owner. A row lock arbitrates concurrent shell
// and page reads. A lost after() task can be reclaimed on a later visit.
export async function resumePrivateCatalog(
  tx: DbOrTransaction,
  profile: CreatorProfile,
  userId: string
): Promise<CreatorProfile> {
  const proof = pendingPrivateArtist(profile.settings);
  if (
    !proof ||
    profile.userId !== userId ||
    profile.spotifyId ||
    !isValueBeforePaywallEnabled()
  )
    return profile;
  const id = proof.spotifyArtistId;
  const locked = await lockedMatch(tx, profile.id, userId, id);
  if (!locked) return profile;
  const receipt = privateCatalog(locked.settings);
  if (locked.isPublic && !receipt) return locked;
  const now = Date.now();
  if (
    receipt &&
    (receipt.status === 'complete' ||
      receipt.artistId !== id ||
      now - receipt.startedAt < 15 * 60_000)
  )
    return locked;
  if (!receipt) {
    const [existing] = await tx
      .select({ id: discogReleases.id })
      .from(discogReleases)
      .where(eq(discogReleases.creatorProfileId, locked.id))
      .limit(1);
    if (existing) return locked;
  }
  const settings = locked.settings as Record<string, unknown>;
  const onboarding = settings.onboarding as Record<string, unknown>;
  const conversationId = onboarding.claimedConversationId;
  const rows =
    !receipt && typeof conversationId === 'string'
      ? await tx
          .select({ toolCalls: chatMessages.toolCalls })
          .from(chatMessages)
          .innerJoin(
            chatConversations,
            eq(chatConversations.id, chatMessages.conversationId)
          )
          .where(
            and(
              eq(chatConversations.userId, userId),
              eq(chatConversations.id, conversationId)
            )
          )
          .orderBy(chatMessages.createdAt)
      : [];
  const match = deriveClaimedOnboardingStateFromMessageRows(rows);
  const artist = match.artist?.id === id ? match.artist : null;
  const url = 'https://open.spotify.com/artist/' + encodeURIComponent(id);
  const fields = receipt
    ? {}
    : privateMatchFields(
        locked,
        artist ?? {
          id,
          url,
          name: proof.artistName ?? locked.username,
          followers: null,
          popularity: null,
          genres: [],
          imageUrl: null,
        }
      );
  const next = {
    ...settings,
    privateCatalog: {
      artistId: id,
      status: 'pending',
      startedAt: now,
      fields: receipt?.fields ?? fields,
    },
  };
  if (!receipt) {
    const preview =
      (artist && match.catalogPreview) ||
      readOnboardingCatalogPreview(onboarding.catalogPreview);
    await savePrivateCatalog(
      tx,
      profile.id,
      id,
      preview?.releases ?? [],
      artist ? match.socialLinks : [],
      locked.usernameNormalized
    );
  }
  await tx
    .update(creatorProfiles)
    .set({ ...fields, settings: next })
    .where(eq(creatorProfiles.id, profile.id));
  scheduleOnboardingCatalogImport({
    userId,
    profileId: profile.id,
    spotifyArtistId: id,
    spotifyArtistUrl: url,
    privateMatch: true,
  });
  return { ...locked, ...fields, settings: next };
}

async function runPrivateImport(input: OnboardingCatalogImportInput) {
  const { userId, profileId, spotifyArtistId: id } = input;
  const session = { clerkUserId: userId };
  const initial = await withDbSessionTx(
    tx => lockedMatch(tx, profileId, userId, id),
    session
  );
  const status = privateCatalog(initial?.settings)?.status;
  if (status !== 'pending') {
    if (status === 'complete') await clearPrivateCaches(input);
    return { imported: 0, total: 0 };
  }
  await privateLinks.queuePrivateArtistLinks(profileId, id);
  const artist = initial?.avatarUrl
    ? null
    : await import('@/lib/spotify').then(m => m.getSpotifyArtist(id));
  const result = await importReleasesFromSpotify(profileId, id, {
    includeTracks: true,
    discoverLinks: false,
    privateCatalog: albums =>
      withDbSessionTx(async tx => {
        const row = await lockedMatch(tx, profileId, userId, id);
        const receipt = privateCatalog(row?.settings);
        if (!row || receipt?.artistId !== id || receipt.status !== 'pending')
          return;
        const fields =
          artist?.id === id
            ? privateMatchFields(row, {
                id,
                name: artist.name,
                url: input.spotifyArtistUrl,
                followers: artist.followers?.total ?? null,
                popularity: artist.popularity ?? null,
                genres: artist.genres ?? [],
                imageUrl: artist.images?.[0]?.url ?? null,
              })
            : {};
        await savePrivateCatalog(tx, profileId, id, albums);
        await tx
          .update(creatorProfiles)
          .set({
            ...fields,
            settings: {
              ...(row.settings as Record<string, unknown>),
              privateCatalog: {
                ...receipt,
                fields: { ...receipt.fields, ...fields },
                status: 'complete',
              },
            },
          })
          .where(eq(creatorProfiles.id, profileId));
      }, session),
  });
  if (!result.success)
    throw new Error('Private Spotify catalog import incomplete');
  await clearPrivateCaches(input);
  await privateLinks.findPrivateArtistLinksNow(profileId, id);
  return { imported: result.imported, total: result.total };
}

async function queuePrivateRetry(input: OnboardingCatalogImportInput) {
  const { enqueueSpotifyImportRetry } = await import('./spotify-import-retry');
  await enqueueSpotifyImportRetry({
    creatorProfileId: input.profileId,
    spotifyArtistId: input.spotifyArtistId,
    privateUserId: input.userId,
  }).catch(cause => captureError('Private catalog retry failed', cause));
}

// Next.js refuses to clear caches in work started by a page visit. The songs
// are saved by then, so the queued job clears them instead (JOV-18179).
async function clearPrivateCaches(input: OnboardingCatalogImportInput) {
  try {
    invalidateReleaseCaches(input.userId, input.profileId);
  } catch {
    await queuePrivateRetry(input);
  }
}

// Re-selecting an artist on an admitted account uses the same account-local
// catalog as chat. No Spotify identity is assigned by a reconnect.
export async function selectAccountArtist(
  profileId: string,
  userId: string,
  id: string
) {
  const { lookupArtistReach, requestClaimVerification } = await import(
    '@/lib/claim/claim-verification.server'
  );
  const { profilePublication } = await import('@/lib/profile/publication');
  const { invalidateProfileCache } = await import('@/lib/cache/profile');
  const { readClaimVerification } = await import(
    '@/lib/claim/claim-verification'
  );
  const { buildOnboardingSettings } = await import('./claim-profile-settings');
  const { followers, name } = await lookupArtistReach(id);
  const reach =
    followers !== null && Number.isSafeInteger(followers) && followers >= 0
      ? followers
      : -1;
  const verification = { spotifyArtistId: id, artistName: name, reach };
  const now = new Date();
  const { handle, proof } = await withDbSessionTx(
    async tx => {
      const [row] = await tx
        .select()
        .from(creatorProfiles)
        .where(
          and(
            eq(creatorProfiles.id, profileId),
            eq(creatorProfiles.userId, userId),
            eq(creatorProfiles.isClaimed, true),
            isNull(creatorProfiles.spotifyId)
          )
        )
        .for('update');
      if (!row || readClaimVerification(row.settings))
        throw new Error('An existing claim must be resolved first');
      const base = (row.settings ?? {}) as Record<string, unknown>;
      const onboarding = base.onboarding as Record<string, unknown> | undefined;
      const settings = buildOnboardingSettings(
        base,
        {
          artist: null,
          handle: row.username,
          socialLinks: [],
          interviewSignals: [],
        },
        String(onboarding?.claimedConversationId ?? ''),
        now,
        verification,
        true
      );
      settings.onboarding = {
        ...onboarding,
        selectedSpotifyArtistId: id,
        selectedSpotifyArtistName: name,
      };
      const proof = readClaimVerification(settings);
      settings.privateCatalog = {
        artistId: id,
        startedAt: now.getTime(),
        status: 'pending',
        fields: {},
      };
      await tx
        .update(creatorProfiles)
        .set({
          settings,
          spotifyFollowers: followers,
          spotifyUrl:
            'https://open.spotify.com/artist/' + encodeURIComponent(id),
          ...(await profilePublication({
            current: row,
            settings,
            tx,
            eligible: row.isPublic === true,
          })),
          updatedAt: now,
        })
        .where(eq(creatorProfiles.id, profileId));
      return { handle: row.usernameNormalized, proof };
    },
    { clerkUserId: userId }
  );
  await invalidateProfileCache(handle, null, { privacyChanged: true });
  if (proof)
    await requestClaimVerification({
      ...verification,
      profileId,
      paid: false,
      proofOnly: true,
      expectedRequest: proof.requestedAt,
      now,
    });
  scheduleOnboardingCatalogImport({
    userId,
    profileId,
    spotifyArtistId: id,
    spotifyArtistUrl:
      'https://open.spotify.com/artist/' + encodeURIComponent(id),
    privateMatch: true,
  });
  return {
    success: true,
    importing: true,
    imported: 0,
    artistName: name ?? '',
    message: 'Importing releases',
    proofPending: Boolean(proof),
  };
}
