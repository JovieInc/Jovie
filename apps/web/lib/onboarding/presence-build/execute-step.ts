import 'server-only';

import { and, count, eq } from 'drizzle-orm';
import { getProfileUrl } from '@/constants/domains';
import { db } from '@/lib/db';
import { discogReleases, discogReleaseTracks } from '@/lib/db/schema/content';
import { dspArtistMatches } from '@/lib/db/schema/dsp-enrichment';
import {
  libraryPresenceFindings,
  libraryRightsholderEvidence,
} from '@/lib/db/schema/library-presence';
import { socialLinks } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { promoDownloads } from '@/lib/db/schema/promo-downloads';
import { runLinkDriftStep } from '@/lib/proof/link-drift.server';
import { publicPlatformDisplayName } from '@/lib/utils/public-url';
import type { PresenceBuildStepId } from './constants';
import type { PresenceBuildArtifact, PresenceBuildFact } from './types';

/** Resolve one step from durable profile data only — never fabricates claims. */
export async function executePresenceBuildStep(
  stepId: PresenceBuildStepId,
  profileId: string
): Promise<PresenceBuildArtifact> {
  switch (stepId) {
    case 'research_artist':
      return researchArtist(profileId);
    case 'check_link_drift':
      return runLinkDriftStep(profileId);
    case 'surface_library_opportunities':
      return surfaceLibraryOpportunities(profileId);
    case 'assemble_profile':
      return assembleProfile(profileId);
    case 'generate_smart_link':
      return generateSmartLink(profileId);
    case 'draft_welcome_post':
      return draftWelcomePost(profileId);
    default: {
      const _exhaustive: never = stepId;
      throw new Error(`Unknown presence-build step: ${_exhaustive}`);
    }
  }
}

/**
 * Read-only onboarding exposure of Library presence primitives (JOV-5694).
 * Reuses the Library optimization contract in
 * `docs/product/library-content-graph-and-artist-rules.md`. Does not send,
 * invent stats, or create a parallel experiment.
 */
async function surfaceLibraryOpportunities(
  profileId: string
): Promise<PresenceBuildArtifact> {
  const [findings, rightsholders, downloads] = await Promise.all([
    db
      .select({
        kind: libraryPresenceFindings.kind,
        status: libraryPresenceFindings.status,
      })
      .from(libraryPresenceFindings)
      .where(eq(libraryPresenceFindings.creatorProfileId, profileId))
      .limit(100),
    db
      .select({ evidenceClass: libraryRightsholderEvidence.evidenceClass })
      .from(libraryRightsholderEvidence)
      .where(eq(libraryRightsholderEvidence.creatorProfileId, profileId))
      .limit(100),
    db
      .select({ id: promoDownloads.id })
      .from(promoDownloads)
      .where(
        and(
          eq(promoDownloads.creatorProfileId, profileId),
          eq(promoDownloads.isActive, true),
          eq(promoDownloads.rightsControlAttested, true)
        )
      )
      .limit(100),
  ]);

  const open = findings.filter(
    finding => finding.status === 'open' || finding.status === 'drafted'
  );
  const countKind = (kind: (typeof findings)[number]['kind']) =>
    open.filter(finding => finding.kind === kind).length;
  const observedRightsholders = rightsholders.filter(
    evidence => evidence.evidenceClass === 'observed'
  ).length;
  const facts = (
    [
      ['Listings to fix', countKind('repair')],
      ['Listings that may not be yours', countKind('collision')],
      ['Places to pitch', countKind('placement_opportunity')],
      ['Credits found', observedRightsholders],
      ['Downloads live', downloads.length],
    ] as const
  )
    .filter(([, total]) => total > 0)
    .map(
      ([label, total]): PresenceBuildFact => ({
        label,
        value: String(total),
      })
    );
  if (facts.length === 0) {
    return empty('Worth a look', 'Nothing needs your attention yet.');
  }

  return {
    title: 'Worth a look',
    summary: 'Found in your work. Nothing was sent.',
    facts,
  };
}

type ProfileCore = {
  id: string;
  username: string | null;
  isPublic: boolean | null;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  spotifyId: string | null;
  spotifyUrl: string | null;
};

async function loadProfileCore(profileId: string): Promise<ProfileCore | null> {
  const [profile] = await db
    .select({
      id: creatorProfiles.id,
      username: creatorProfiles.username,
      isPublic: creatorProfiles.isPublic,
      displayName: creatorProfiles.displayName,
      bio: creatorProfiles.bio,
      avatarUrl: creatorProfiles.avatarUrl,
      spotifyId: creatorProfiles.spotifyId,
      spotifyUrl: creatorProfiles.spotifyUrl,
    })
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId))
    .limit(1);
  return profile ?? null;
}

async function countActiveLinks(profileId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(socialLinks)
    .where(
      and(
        eq(socialLinks.creatorProfileId, profileId),
        eq(socialLinks.state, 'active')
      )
    );
  return row?.value ?? 0;
}

async function countTracks(profileId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(discogReleaseTracks)
    .innerJoin(
      discogReleases,
      eq(discogReleases.id, discogReleaseTracks.releaseId)
    )
    .where(eq(discogReleases.creatorProfileId, profileId));
  return row?.value ?? 0;
}

async function researchArtist(
  profileId: string
): Promise<PresenceBuildArtifact> {
  const profile = await loadProfileCore(profileId);
  if (!profile) {
    return empty('Found online', 'No page found yet.');
  }

  const [dspRows, linkRows] = await Promise.all([
    db
      .select({
        providerId: dspArtistMatches.providerId,
        status: dspArtistMatches.status,
      })
      .from(dspArtistMatches)
      .where(eq(dspArtistMatches.creatorProfileId, profileId))
      .limit(20),
    db
      .select({ platform: socialLinks.platform })
      .from(socialLinks)
      .where(
        and(
          eq(socialLinks.creatorProfileId, profileId),
          eq(socialLinks.state, 'active')
        )
      )
      .limit(20),
  ]);

  // Their own name is not a finding, and the address behind a match is ours to
  // keep: say where they were found, in the names they know.
  const musicServices = dspRows
    .filter(
      row => row.status === 'confirmed' || row.status === 'auto_confirmed'
    )
    .map(row => row.providerId);
  if (profile.spotifyId || profile.spotifyUrl) musicServices.unshift('spotify');
  const services = displayNames(musicServices);
  const links = displayNames(linkRows.map(row => row.platform)).filter(
    name => !services.includes(name)
  );

  const facts: PresenceBuildFact[] = [];
  if (services.length > 0) {
    facts.push({ label: 'Listen on', value: services.join(', ') });
  }
  if (links.length > 0) {
    facts.push({ label: 'Follow on', value: links.join(', ') });
  }
  if (facts.length === 0) {
    return empty('Found online', 'No public accounts found yet.');
  }
  return {
    title: 'Found online',
    summary: 'Accounts matched to you.',
    facts,
  };
}

/** Provider ids as the names people know, each once. */
function displayNames(ids: readonly (string | null)[]): string[] {
  return [
    ...new Set(
      ids
        .filter((id): id is string => Boolean(id))
        .map(id => publicPlatformDisplayName(id))
    ),
  ];
}

async function assembleProfile(
  profileId: string
): Promise<PresenceBuildArtifact> {
  const profile = await loadProfileCore(profileId);
  if (!profile) return empty('On your page', 'No page found yet.');

  const [releaseRow] = await db
    .select({ value: count() })
    .from(discogReleases)
    .where(eq(discogReleases.creatorProfileId, profileId));
  const [trackCount, linkCount] = await Promise.all([
    countTracks(profileId),
    countActiveLinks(profileId),
  ]);

  const facts = (
    [
      ['Releases', releaseRow?.value ?? 0],
      ['Tracks', trackCount],
      ['Links', linkCount],
    ] as const
  )
    .filter(([, total]) => total > 0)
    .map(
      ([label, total]): PresenceBuildFact => ({
        label,
        value: String(total),
      })
    );
  if (facts.length === 0) {
    return empty('On your page', 'Nothing on the page yet.');
  }
  return {
    title: 'On your page',
    summary: 'Already on your page.',
    facts,
  };
}

async function generateSmartLink(
  profileId: string
): Promise<PresenceBuildArtifact> {
  const profile = await loadProfileCore(profileId);
  // Private until we confirm who they are: an address nobody can open is not
  // a result.
  if (!profile?.username || !profile.isPublic) {
    return empty('Your page', 'Not public yet.');
  }
  const href = getProfileUrl(profile.username);
  return {
    title: 'Your page',
    summary: 'Your page is live.',
    facts: [{ label: 'Address', value: shortAddress(href) }],
    href,
  };
}

async function draftWelcomePost(
  profileId: string
): Promise<PresenceBuildArtifact> {
  const profile = await loadProfileCore(profileId);
  // Never hand them a post that sends people to a page nobody can open.
  if (!profile?.username || !profile.isPublic) {
    return empty('Your first post', 'Not public yet.');
  }

  const trackCount = await countTracks(profileId);
  const address = shortAddress(getProfileUrl(profile.username));
  return {
    title: 'Your first post',
    summary: 'A draft for you to use or change. Nothing was sent.',
    facts: [],
    draftText:
      trackCount > 0
        ? `All my music is in one place now: ${address}`
        : `Everything I make is in one place now: ${address}`,
  };
}

/** The address people type: no scheme, no trailing slash. */
function shortAddress(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

function empty(title: string, summary: string): PresenceBuildArtifact {
  return { title, summary, facts: [], empty: true };
}
