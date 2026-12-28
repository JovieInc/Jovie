/**
 * Release Smart Link Landing Page (/r/[slug])
 *
 * LEGACY ROUTE: This route handles the old URL format ({releaseSlug}--{profileId}).
 * New URLs use the format /{handle}/{slug} instead.
 *
 * This route will:
 * 1. Check if the slug is in legacy format (contains '--')
 * 2. If legacy, redirect to the new canonical URL
 * 3. Otherwise, render the landing page (for backwards compatibility)
 */

import { and, eq } from 'drizzle-orm';
import { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, permanentRedirect, redirect } from 'next/navigation';
import { NextRequest } from 'next/server';
import { cache } from 'react';
import { creatorToArtist } from '@/app/[username]/[slug]/_lib/creator-to-artist';
import { BASE_URL, UNKNOWN_ARTIST } from '@/constants/app';
import { COMPANY_IDENTITY } from '@/data/companyIdentity';
import { isSmartLinkCrawler } from '@/lib/analytics/smart-link-admission';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { discogReleases, providerLinks } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { getProviderConfidence } from '@/lib/discography/audio-qa';
import {
  PRIMARY_PROVIDER_KEYS,
  PROVIDER_CONFIG,
} from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import { releaseRedirect } from '@/lib/library/release-redirect';
import { isCreatorRowPubliclyVisible } from '@/lib/profile/public-creator-visibility.server';
import { getPublicProfileRobots } from '@/lib/profile/public-profile-indexing-policy';
import { publicReleaseEligibilitySqlPredicate } from '@/lib/profile/public-release-eligibility';
import {
  allowIfRateLimitBackendDegraded,
  publicClickLimiter,
} from '@/lib/rate-limit';
import { trackServerEvent } from '@/lib/server-analytics';
import { detectBot } from '@/lib/utils/bot-detection';
import { extractClientIP } from '@/lib/utils/ip-extraction';
import { appendUTMParamsToUrl, extractUTMParams } from '@/lib/utm';
import { ReleaseLandingPage } from './ReleaseLandingPage';

// Use ISR with 5-minute revalidation for smart link pages
// This allows caching while still picking up provider link changes reasonably fast
export const revalidate = 300;

interface PageProps {
  readonly params: Promise<{ slug: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * Parse the smart link slug to extract releaseSlug and profileId
 * Format: {releaseSlug}--{profileId}
 */
function parseSmartLinkSlug(slug: string): {
  releaseSlug: string;
  profileId: string;
} | null {
  const separator = '--';
  const lastSeparatorIndex = slug.lastIndexOf(separator);

  if (lastSeparatorIndex === -1) {
    return null;
  }

  const releaseSlug = slug.slice(0, lastSeparatorIndex);
  const profileId = slug.slice(lastSeparatorIndex + separator.length);

  if (!releaseSlug || !profileId) {
    return null;
  }

  return { releaseSlug, profileId };
}

// creator_profiles.id is a uuid column. Postgres throws 22P02 when a non-UUID
// string is compared against it, so a malformed legacy smart-link id must be
// rejected before it reaches the query (it could never match a row anyway).
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * Fetch release data with provider links and creator info.
 * Wrapped with React.cache() to deduplicate calls between generateMetadata and page render.
 * Uses Promise.all() to parallelize independent queries.
 */
const getReleaseData = cache(async (releaseSlug: string, profileId: string) => {
  if (!isUuid(profileId)) {
    return null;
  }

  // Fetch release and creator in parallel (both only need profileId)
  const [releaseResult, creatorResult] = await Promise.all([
    db
      .select()
      .from(discogReleases)
      .where(
        and(
          eq(discogReleases.creatorProfileId, profileId),
          eq(discogReleases.slug, releaseSlug),
          publicReleaseEligibilitySqlPredicate()
        )
      )
      .limit(1),
    db
      .select({
        displayName: creatorProfiles.displayName,
        username: creatorProfiles.username,
        usernameNormalized: creatorProfiles.usernameNormalized,
        avatarUrl: creatorProfiles.avatarUrl,
        userId: creatorProfiles.userId,
        isClaimed: creatorProfiles.isClaimed,
        isPublic: creatorProfiles.isPublic,
        settings: creatorProfiles.settings,
        ownerEmail: users.email,
      })
      .from(creatorProfiles)
      .leftJoin(users, eq(users.id, creatorProfiles.userId))
      .where(eq(creatorProfiles.id, profileId))
      .limit(1),
  ]);

  const [release] = releaseResult;
  const [creator] = creatorResult;

  if (
    !release ||
    !creator ||
    !isCreatorRowPubliclyVisible({
      handle: creator.usernameNormalized || creator.username.toLowerCase(),
      isPublic: creator.isPublic,
      ownerEmail: creator.ownerEmail,
      settings: creator.settings,
    })
  ) {
    return null;
  }

  // Fetch provider links (requires release.id from first query)
  const links = await db
    .select()
    .from(providerLinks)
    .where(
      and(
        eq(providerLinks.ownerType, 'release'),
        eq(providerLinks.releaseId, release.id)
      )
    );

  return {
    release,
    providerLinks: links,
    creator: creator ?? {
      displayName: null,
      username: UNKNOWN_ARTIST,
      usernameNormalized: null,
      avatarUrl: null,
      userId: null,
      isClaimed: false,
    },
    creatorHandle: creator?.usernameNormalized ?? null,
  };
});

/**
 * Pick the best provider URL based on priority
 */
function pickProviderUrl(
  providerLinksData: { providerId: string; url: string }[],
  forcedProvider?: ProviderKey | null
): string | null {
  // When a provider is explicitly requested (?dsp=), do not fall back to others.
  if (forcedProvider) {
    return (
      providerLinksData.find(link => link.providerId === forcedProvider)?.url ??
      null
    );
  }

  for (const key of PRIMARY_PROVIDER_KEYS) {
    const match = providerLinksData.find(link => link.providerId === key);
    if (match?.url) return match.url;
  }

  // Fallback to any available provider
  const fallback = providerLinksData.find(link => link.url);
  return fallback?.url ?? null;
}

export default async function ReleaseSmartLinkPage({
  params,
  searchParams,
}: Readonly<PageProps>) {
  const { slug } = await params;
  const allSearchParams = await searchParams;
  const dspParam = allSearchParams.dsp;
  const dsp = typeof dspParam === 'string' ? dspParam : undefined;
  const utmParams = extractUTMParams(
    new URLSearchParams(
      Object.entries(allSearchParams).flatMap(([key, value]) => {
        if (Array.isArray(value)) {
          return value.map(v => [key, v]);
        }
        return typeof value === 'string' ? [[key, value]] : [];
      })
    )
  );

  if (!slug) {
    notFound();
  }

  // Parse the slug (legacy format: {releaseSlug}--{profileId})
  const parsed = parseSmartLinkSlug(slug);
  if (!parsed) {
    notFound();
  }

  const { releaseSlug, profileId } = parsed;

  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(allSearchParams))
    if (typeof value === 'string') query.set(name, value);
  const key = query.get('key');
  if (key && isUuid(profileId)) {
    const { getPrivateAssetSharePageData } = await import(
      '@/app/p/[token]/private-asset-share-page-data'
    );
    const result = await getPrivateAssetSharePageData(key);
    if (
      result.status === 'ready' &&
      result.view.itemKind === 'release' &&
      result.view.smartLinkPath ===
        '/' + result.view.artistHandle + '/' + releaseSlug
    ) {
      const [owner] = await db
        .select({ id: discogReleases.id })
        .from(discogReleases)
        .where(
          and(
            eq(discogReleases.creatorProfileId, profileId),
            eq(discogReleases.id, result.view.assetId)
          )
        )
        .limit(1);
      if (owner)
        redirect(releaseRedirect(result.view.smartLinkPath, query, key));
    }
  }
  // Fetch release data
  const data = await getReleaseData(releaseSlug, profileId);
  if (!data) {
    notFound();
  }

  // REDIRECT TO NEW URL FORMAT
  // Look up the creator's handle and redirect to the new canonical URL
  if (data.creatorHandle) {
    // Build new URL with query params preserved
    const newPath = `/${data.creatorHandle}/${data.release.slug}`;
    const newUrl = releaseRedirect(newPath, query);
    permanentRedirect(newUrl);
  }
  // If creator not found, fall through to render the page (shouldn't happen)

  const { release, providerLinks: links, creator } = data;

  // If dsp is specified, redirect immediately
  if (dsp) {
    const providerKey = dsp as ProviderKey;

    // Validate provider
    if (!PROVIDER_CONFIG[providerKey]) {
      notFound();
    }

    const targetUrl = pickProviderUrl(links, providerKey);
    if (!targetUrl) {
      notFound();
    }

    const requestHeaders = await headers();
    const analyticsRequest = new NextRequest(`${BASE_URL}/r/${slug}`, {
      headers: requestHeaders,
    });
    const botDetection = detectBot(analyticsRequest, `/r/${slug}`);
    const rateLimit = isSmartLinkCrawler(botDetection)
      ? null
      : allowIfRateLimitBackendDegraded(
          await publicClickLimiter.limit(extractClientIP(requestHeaders)),
          { route: '/r/[slug]', operation: 'smart_link_analytics' }
        );

    if (rateLimit?.success) {
      // Persist admitted human clicks before redirect so the serverless
      // request cannot end before analytics delivery completes.
      await trackServerEvent('smart_link_clicked', {
        releaseId: release.id,
        profileId,
        provider: providerKey,
        releaseTitle: release.title,
        utm_source: utmParams.utm_source,
        utm_medium: utmParams.utm_medium,
        utm_content: utmParams.utm_content,
        utm_campaign_matches_release: utmParams.utm_campaign === release.slug,
      });
    }

    redirect(appendUTMParamsToUrl(targetUrl, utmParams));
  }

  // Build provider data for the landing page
  const providers = PRIMARY_PROVIDER_KEYS.map(key => {
    const link = links.find(l => l.providerId === key);
    return {
      key,
      label: PROVIDER_CONFIG[key].label,
      accent: PROVIDER_CONFIG[key].accent,
      url: link?.url ?? null,
      confidence: link ? getProviderConfidence(link) : 'unknown',
    };
  }).filter(p => p.url); // Only show providers with URLs

  // Also include secondary providers that have URLs
  const secondaryProviders = (Object.keys(PROVIDER_CONFIG) as ProviderKey[])
    .filter(key => !PRIMARY_PROVIDER_KEYS.includes(key))
    .map(key => {
      const link = links.find(l => l.providerId === key);
      return {
        key,
        label: PROVIDER_CONFIG[key].label,
        accent: PROVIDER_CONFIG[key].accent,
        url: link?.url ?? null,
        confidence: link ? getProviderConfidence(link) : 'unknown',
      };
    })
    .filter(p => p.url);

  const allProviders = [...providers, ...secondaryProviders];
  const isUnreleased = Boolean(
    release.releaseDate && release.releaseDate > new Date()
  );
  return (
    <ReleaseLandingPage
      alertsArtist={
        creator.isClaimed && !isUnreleased
          ? creatorToArtist({ ...creator, id: profileId })
          : null
      }
      release={{
        title: release.title,
        artworkUrl: release.artworkUrl ?? null,
        releaseDate: release.releaseDate?.toISOString() ?? null,
      }}
      artist={{
        name: creator.displayName ?? creator.username,
        handle: creator.usernameNormalized ?? null,
        avatarUrl: creator.avatarUrl ?? null,
      }}
      providers={allProviders}
      tracking={{
        contentType: 'release',
        contentId: release.id,
        smartLinkSlug: release.slug,
      }}
      utmParams={utmParams}
    />
  );
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;

  if (!slug) {
    return {
      title: 'Release Not Found',
    };
  }

  const parsed = parseSmartLinkSlug(slug);
  if (!parsed) {
    return {
      title: 'Release Not Found',
    };
  }

  const data = await getReleaseData(parsed.releaseSlug, parsed.profileId);
  if (!data) {
    return {
      title: 'Release Not Found',
    };
  }

  const { release, creator } = data;
  const artistName = creator.displayName ?? creator.username;
  const title = `${release.title} by ${artistName}`;
  const description = `Listen to "${release.title}" by ${artistName} on your favorite streaming platform.`;
  const canonicalUrl = `${BASE_URL}/${creator.usernameNormalized}/${release.slug}`;
  const imageUrl = release.artworkUrl || `${BASE_URL}/og/default.png`;
  const imageWidth = release.artworkUrl ? 640 : 1200;
  const imageHeight = release.artworkUrl ? 640 : 630;

  return {
    title,
    description,
    metadataBase: new URL(BASE_URL),
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      type: 'music.album',
      url: canonicalUrl,
      title,
      description,
      siteName: 'Jovie',
      locale: 'en_US',
      images: [
        {
          url: imageUrl,
          width: imageWidth,
          height: imageHeight,
          alt: `${release.title} album artwork`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      creator: COMPANY_IDENTITY.xHandle,
      site: COMPANY_IDENTITY.xHandle,
      images: [
        {
          url: imageUrl,
          alt: `${release.title} album artwork`,
        },
      ],
    },
    robots: getPublicProfileRobots(
      creator.usernameNormalized ?? creator.username
    ),
  };
}
