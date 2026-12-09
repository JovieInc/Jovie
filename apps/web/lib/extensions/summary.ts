import type {
  ExtensionContextSummary,
  ExtensionDiscoverySuggestion,
  ExtensionEntitySummary,
  ExtensionPageKind,
  ExtensionPrimaryAction,
  ExtensionShellCopy,
  ExtensionSummaryResponse,
} from '@jovie/extension-contracts';
import { and, asc, desc, eq, gte } from 'drizzle-orm';
import { getSessionContext } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { socialLinks } from '@/lib/db/schema/links';
import { tourDates } from '@/lib/db/schema/tour';
import { getReleasesForProfile } from '@/lib/discography/queries';
import { getMatchingDomainConfig } from '@/lib/extensions/flags';

type SupportedPage = {
  kind: ExtensionPageKind;
  label: string;
} | null;

function classifyPage(url: URL): SupportedPage {
  const config = getMatchingDomainConfig(url.hostname);
  if (!config) return null;

  return { kind: config.pageKind, label: config.pageLabel };
}

function getShellCopy(
  status: 'ready' | 'no_match',
  pageKind: ExtensionPageKind,
  displayName: string
): ExtensionShellCopy {
  if (status === 'no_match') {
    return {
      title: 'No Releases Ready Yet',
      body: `Open a release in Jovie for ${displayName}, then come back here to review the metadata.`,
    };
  }

  const titles: Record<ExtensionPageKind, ExtensionShellCopy> = {
    unsupported: {
      title: 'Jovie Is Standing By',
      body: 'Open a supported page to see relevant entities and one-click actions.',
    },
    artist: {
      title: displayName,
      body: 'Profile context is ready for this page.',
    },
    release: {
      title: 'Release Metadata Is Ready',
      body: `Jovie pulled release details for ${displayName} so you can review and autofill this form.`,
    },
    lyrics: {
      title: 'Lyrics Context Is Ready',
      body: 'Sync lyrics, copy metadata, or insert fields from the right release.',
    },
    tour: {
      title: 'Tour Context Is Ready',
      body: 'Upcoming dates and venue details are ready for one-click actions.',
    },
    email: {
      title: 'Pitch Context Is Ready',
      body: 'Insert artist, release, and link details without leaving the compose flow.',
    },
    discovery: {
      title: 'Discovery Context Is Ready',
      body: 'Jovie can help you connect missing profile links from this page.',
    },
  };

  return titles[pageKind];
}

function buildContext(
  url: URL,
  title: string | null,
  supportedPage: SupportedPage
): ExtensionContextSummary {
  return {
    pageKind: supportedPage?.kind ?? 'unsupported',
    host: url.hostname,
    url: url.toString(),
    title,
    statusLabel: supportedPage?.label ?? 'Unsupported Page',
  };
}

function buildPrimaryAction(
  pageKind: ExtensionPageKind,
  entityKind: ExtensionEntitySummary['kind']
): ExtensionPrimaryAction {
  if (pageKind === 'lyrics') {
    return {
      kind: 'sync',
      label: entityKind === 'release' ? 'Sync Lyrics' : 'Open',
    };
  }

  if (pageKind === 'tour') {
    return {
      kind: entityKind === 'tourDate' ? 'insert' : 'open',
      label: entityKind === 'tourDate' ? 'Insert' : 'Open',
    };
  }

  if (pageKind === 'artist' || pageKind === 'discovery') {
    return {
      kind: entityKind === 'profile' ? 'sync' : 'open',
      label: entityKind === 'profile' ? 'Sync' : 'Open',
    };
  }

  return {
    kind: 'copy',
    label: 'Copy',
  };
}

function formatDisplayDate(value: Date | string | null | undefined): string {
  if (!value) return 'No Date';

  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return 'No Date';

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function hasPlatformLink(
  links: readonly { platform: string }[],
  platform: string
): boolean {
  return links.some(link => link.platform.toLowerCase() === platform);
}

export async function buildExtensionSummary(params: {
  subject: string;
  pageUrl: URL;
  pageTitle: string | null;
}): Promise<ExtensionSummaryResponse> {
  const url = params.pageUrl;
  const supportedPage = classifyPage(url);
  const { profile } = await getSessionContext({
    clerkUserId: params.subject,
    requireProfile: false,
  });

  if (!profile || !supportedPage) {
    return {
      subject: params.subject,
      status: 'unsupported',
      context: buildContext(url, params.pageTitle, null),
      shellCopy: profile
        ? {
            title: 'Open A Supported Form',
            body: 'Open a distributor or publisher form to autofill release metadata from Jovie.',
          }
        : {
            title: 'Finish setting up your profile',
            body: 'Continue setup at jov.ie/start, then return here to autofill from Jovie.',
          },
      suggestion: null,
      entities: [],
      discoverySuggestions: [],
    };
  }

  const displayName =
    profile.displayName ??
    profile.username ??
    profile.usernameNormalized ??
    'Jovie';
  const context = buildContext(url, params.pageTitle, supportedPage);

  const [releases, upcomingTourDates, activeLinks] = await Promise.all([
    getReleasesForProfile(profile.id),
    db
      .select({
        id: tourDates.id,
        title: tourDates.title,
        startDate: tourDates.startDate,
        venueName: tourDates.venueName,
        city: tourDates.city,
        region: tourDates.region,
        country: tourDates.country,
        ticketUrl: tourDates.ticketUrl,
      })
      .from(tourDates)
      .where(
        and(
          eq(tourDates.profileId, profile.id),
          gte(tourDates.startDate, new Date())
        )
      )
      .orderBy(asc(tourDates.startDate))
      .limit(5),
    db
      .select({
        id: socialLinks.id,
        platform: socialLinks.platform,
        url: socialLinks.url,
      })
      .from(socialLinks)
      .where(
        and(
          eq(socialLinks.creatorProfileId, profile.id),
          eq(socialLinks.state, 'active')
        )
      )
      .orderBy(desc(socialLinks.updatedAt))
      .limit(12),
  ]);

  const releaseEntities: ExtensionEntitySummary[] = releases
    .slice(0, 5)
    .map(release => ({
      id: release.id,
      kind: 'release',
      title: release.title,
      subtitle: release.artistNames?.join(', ') ?? displayName,
      imageUrl: release.artworkUrl ?? null,
      metadataLine: formatDisplayDate(release.releaseDate),
      primaryAction: buildPrimaryAction(supportedPage.kind, 'release'),
      fields: [
        {
          id: 'release-title',
          label: 'Release Title',
          value: release.title,
          actions: ['copy', 'insert'],
        },
        {
          id: 'artist-name',
          label: 'Artist Name',
          value: release.artistNames?.join(', ') ?? displayName,
          actions: ['copy', 'insert'],
        },
        {
          id: 'release-date',
          label: 'Release Date',
          value: formatDisplayDate(release.releaseDate),
          actions: ['copy', 'insert'],
        },
        ...(release.trackSummary?.primaryIsrc
          ? [
              {
                id: 'primary-isrc',
                label: 'Primary ISRC',
                value: release.trackSummary.primaryIsrc,
                actions: ['copy', 'insert'] as const,
              },
            ]
          : []),
      ],
    }));

  const profileEntity: ExtensionEntitySummary = {
    id: profile.id,
    kind: 'profile',
    title: displayName,
    subtitle: profile.username ? `@${profile.username}` : null,
    imageUrl: profile.avatarUrl ?? null,
    metadataLine: activeLinks.length
      ? `${activeLinks.length} Active Links`
      : 'Artist Profile',
    primaryAction: buildPrimaryAction(supportedPage.kind, 'profile'),
    fields: [
      {
        id: 'display-name',
        label: 'Display Name',
        value: displayName,
        actions: ['copy', 'insert'],
      },
      ...(profile.username
        ? [
            {
              id: 'username',
              label: 'Username',
              value: `@${profile.username}`,
              actions: ['copy', 'insert'] as const,
            },
          ]
        : []),
    ],
  };

  const tourEntities: ExtensionEntitySummary[] = upcomingTourDates.map(
    date => ({
      id: date.id,
      kind: 'tourDate',
      title: date.title ?? date.venueName,
      subtitle: [date.city, date.region, date.country]
        .filter(Boolean)
        .join(', '),
      imageUrl: null,
      metadataLine: formatDisplayDate(date.startDate),
      primaryAction: buildPrimaryAction(supportedPage.kind, 'tourDate'),
      fields: [
        {
          id: 'venue-name',
          label: 'Venue',
          value: date.venueName,
          actions: ['copy', 'insert'],
        },
        {
          id: 'event-date',
          label: 'Date',
          value: formatDisplayDate(date.startDate),
          actions: ['copy', 'insert'],
        },
        ...(date.ticketUrl
          ? [
              {
                id: 'ticket-url',
                label: 'Ticket URL',
                value: date.ticketUrl,
                actions: ['copy', 'insert'] as const,
              },
            ]
          : []),
      ],
    })
  );

  const orderedEntities: ExtensionEntitySummary[] = (() => {
    if (supportedPage.kind === 'tour') {
      return [...tourEntities, ...releaseEntities, profileEntity];
    }
    if (supportedPage.kind === 'release') {
      return [...releaseEntities];
    }
    if (supportedPage.kind === 'lyrics' || supportedPage.kind === 'email') {
      return [...releaseEntities, profileEntity, ...tourEntities];
    }
    return [profileEntity, ...releaseEntities, ...tourEntities];
  })();

  const discoverySuggestions: ExtensionDiscoverySuggestion[] = [];

  if (
    supportedPage.kind === 'discovery' &&
    !hasPlatformLink(activeLinks, 'instagram')
  ) {
    discoverySuggestions.push({
      id: 'instagram-link',
      title: 'Add This Instagram',
      body: 'Jovie can connect this Instagram profile to your artist identity.',
      actionLabel: 'Add Link',
    });
  }

  if (
    url.hostname.toLowerCase() === 'open.spotify.com' &&
    !hasPlatformLink(activeLinks, 'spotify')
  ) {
    discoverySuggestions.push({
      id: 'spotify-link',
      title: 'Add This Spotify Profile',
      body: 'We found a Spotify surface that is not connected to your profile yet.',
      actionLabel: 'Review Link',
    });
  }

  const suggestion = orderedEntities[0] ?? null;

  if (!suggestion) {
    return {
      subject: params.subject,
      status: 'no_match',
      context,
      shellCopy: getShellCopy('no_match', supportedPage.kind, displayName),
      suggestion: null,
      entities: [],
      discoverySuggestions,
    };
  }

  return {
    subject: params.subject,
    status: 'ready',
    context,
    shellCopy: getShellCopy('ready', supportedPage.kind, displayName),
    suggestion,
    entities: orderedEntities,
    discoverySuggestions,
  };
}
