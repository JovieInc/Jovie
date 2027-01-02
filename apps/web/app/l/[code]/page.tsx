import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { NextRequest } from 'next/server';
import { ReleaseLandingPage } from '@/app/r/[slug]/ReleaseLandingPage';
import { BASE_URL } from '@/constants/app';
import { buildVerifiedProfileClaimHref } from '@/data/marketingCtaIntents';
import { isSmartLinkCrawler } from '@/lib/analytics/smart-link-admission';
import {
  PRIMARY_PROVIDER_KEYS,
  PROVIDER_CONFIG,
} from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import {
  allowIfRateLimitBackendDegraded,
  publicClickLimiter,
} from '@/lib/rate-limit';
import { trackServerEvent } from '@/lib/server-analytics';
import {
  bylineForLink,
  shouldRefreshArtistCredits,
} from '@/lib/smart-link-mvp/artist-credits';
import {
  loadCreditProfiles,
  scheduleSmartLinkArtistCredits,
} from '@/lib/smart-link-mvp/artist-credits.server';
import { claimedReleasePath } from '@/lib/smart-link-mvp/claimed-release';
import { isLinkCreatorDevice } from '@/lib/smart-link-mvp/creator-cookie';
import { isTakenDown } from '@/lib/smart-link-mvp/identity';
import { jovieLinkMetadata } from '@/lib/smart-link-mvp/page-metadata';
import {
  findSmartLinkByCode,
  findSmartLinkPageByCode,
  recordSmartLinkArrival,
} from '@/lib/smart-link-mvp/store';
import { detectBot } from '@/lib/utils/bot-detection';
import { extractClientIP } from '@/lib/utils/ip-extraction';

export const dynamic = 'force-dynamic';

const CODE_PATTERN = /^[a-z2-9]{8}$/;

interface PageProps {
  readonly searchParams?: Promise<
    Record<string, string | string[] | undefined>
  >;
  readonly params: Promise<{ code: string }>;
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { code } = await params;
  if (!CODE_PATTERN.test(code)) return {};
  const link = await findSmartLinkByCode(code);
  if (!link || isTakenDown(link)) return {};
  const pageUrl = new URL(`/l/${code}`, BASE_URL).toString();
  return jovieLinkMetadata({
    title: link.title,
    artistName: link.artistName,
    artworkUrl: link.artworkUrl,
    pageUrl,
  });
}

function orderedProviders(
  providers: ReadonlyArray<{ key: string; label: string; url: string }>
) {
  const rank = new Map(PRIMARY_PROVIDER_KEYS.map((key, index) => [key, index]));
  return [...providers]
    .flatMap(provider => {
      const config = PROVIDER_CONFIG[provider.key as ProviderKey];
      if (!config) return [];
      return [
        {
          key: provider.key as ProviderKey,
          label: config.label,
          accent: config.accent,
          url: provider.url,
        },
      ];
    })
    .sort((left, right) => {
      const leftRank = rank.get(left.key) ?? 100;
      const rightRank = rank.get(right.key) ?? 100;
      return leftRank - rightRank;
    });
}

export default async function JovieLinkPage({
  params,
  searchParams,
}: PageProps) {
  const { code } = await params;
  if (!CODE_PATTERN.test(code)) notFound();
  const link = await findSmartLinkPageByCode(code);
  if (!link || isTakenDown(link)) notFound();

  const requestHeaders = await headers();
  const request = new NextRequest(`${BASE_URL}/l/${code}`, {
    headers: requestHeaders,
  });
  const detection = detectBot(request, `/l/${code}`);
  let smartLinkViewId: string | undefined;
  const crawler = isSmartLinkCrawler(detection);
  if (!crawler) {
    const rateLimit = allowIfRateLimitBackendDegraded(
      await publicClickLimiter.limit(extractClientIP(requestHeaders)),
      { route: '/l/[code]', operation: 'smart_link_click' }
    );
    if (rateLimit?.success) {
      await recordSmartLinkArrival(code);
      const view = await trackServerEvent('smart_link_viewed', { code });
      if (view.ok && view.eventId) smartLinkViewId = view.eventId;
    }
  }

  const credits = link.artistCredits;
  const profiles = await loadCreditProfiles(
    (credits ?? []).map(credit => credit.spotifyId)
  ).catch(() => new Map());
  if (shouldRefreshArtistCredits(link, Date.now())) {
    scheduleSmartLinkArtistCredits(code);
  }
  const destination = await claimedReleasePath(link, profiles).catch(
    () => null
  );
  if (destination) {
    const tags = new URLSearchParams();
    for (const [key, value] of Object.entries((await searchParams) ?? {})) {
      if (
        /^utm_(source|medium|campaign|term|content|id)$/.test(key) &&
        typeof value === 'string'
      )
        tags.set(key, value);
    }
    const query = tags.size ? '?' + tags.toString() : '';
    const fragment = smartLinkViewId ? '#link-view=' + smartLinkViewId : '';
    redirect(destination + query + fragment);
  }
  const handles = new Map(
    [...profiles].map(([spotifyId, profile]) => [spotifyId, profile.handle])
  );
  const byline = bylineForLink(credits, handles, link.artistName);
  const lead = byline[0] ?? { name: link.artistName ?? '', handle: null };
  const claimMenuHref = `/l/${code}/claim`;
  const leadProfile = credits?.[0] ? profiles.get(credits[0].spotifyId) : null;

  return (
    <ReleaseLandingPage
      alertsArtist={null}
      release={{
        title: link.title ?? 'Jovie link',
        artworkUrl: link.artworkUrl,
        releaseDate: null,
      }}
      artist={{
        name: lead.name,
        handle: lead.handle,
        avatarUrl: null,
      }}
      primaryArtists={byline.length > 1 ? byline : undefined}
      claimMenuHref={claimMenuHref}
      claimBanner={
        credits?.[0] &&
        !leadProfile?.isClaimed &&
        isLinkCreatorDevice(code, request.cookies)
          ? {
              linkCode: code,
              // One artist with a profile goes straight to its claim. Several,
              // or one without a profile yet, pick their name first.
              claimHref:
                leadProfile && byline.length === 1
                  ? buildVerifiedProfileClaimHref(leadProfile.handle)
                  : claimMenuHref,
            }
          : null
      }
      providers={orderedProviders(link.providers)}
      tracking={{
        contentType: link.kind === 'artist' ? 'release' : 'track',
        contentId: code,
        smartLinkSlug: code,
        smartLinkViewId,
      }}
    />
  );
}
