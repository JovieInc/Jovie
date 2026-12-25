import 'server-only';

import { publicEnv } from '@/lib/env-public';
import { loadReleaseTiming, type ReleaseTiming } from './draft-readiness';
import { checkLink } from './link-check';
import type {
  ReleaseDistributionDraft,
  ReleaseDistributionDrafts,
  ReleaseToRevenueRunStepOutputs,
  ReleaseToRevenueStoreListing,
  ResolvedDesignPartnerConfig,
} from './types';

function buildAbsoluteUrl(path: string): string {
  const base = publicEnv.NEXT_PUBLIC_PROFILE_URL.replace(/\/$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}

async function findFirstWorkingLink(
  links: readonly string[]
): Promise<string | null> {
  const results = await Promise.all(links.map(checkLink));
  return links.find((_, index) => results[index] === 'working') ?? null;
}

/**
 * The page of a merch item this run listed for sale, or null when there is
 * none a fan can open. There is no merch index page to fall back to.
 */
async function resolveMerchDropLink(
  creatorUsername: string,
  storeListing: ReleaseToRevenueStoreListing
): Promise<string | null> {
  if (storeListing.status === 'connect-not-ready') return null;
  return findFirstWorkingLink(
    storeListing.merchCardIds.map(id =>
      buildAbsoluteUrl(`/${creatorUsername}/merch/${id}`)
    )
  );
}

/**
 * The release's own page, or a streaming link when that page is gone. A page
 * that gave no answer is kept: approval checks it again before any send.
 */
async function resolveReleaseLink(
  stepOutputs: ReleaseToRevenueRunStepOutputs
): Promise<string | null> {
  const { release, designPartner } = stepOutputs;
  const releasePage = buildAbsoluteUrl(
    release.smartLinkPath ??
      (release.slug
        ? `/${designPartner.creatorUsername}/${release.slug}`
        : `/${designPartner.creatorUsername}`)
  );
  if ((await checkLink(releasePage)) !== 'broken') return releasePage;
  return findFirstWorkingLink(release.links.map(link => link.url));
}

function buildReleaseLines(
  title: string,
  link: string,
  timing: ReleaseTiming
): {
  readonly announcement: string;
  readonly cta: string;
  readonly sms: string;
} {
  if (timing === 'new') {
    return {
      announcement: `New music is live. "${title}" is out now. Listen: ${link}`,
      cta: `Tap in for "${title}". ${link}`,
      sms: `"${title}" is out now. Listen: ${link}`,
    };
  }
  if (timing === 'upcoming') {
    return {
      announcement: `"${title}" is on the way. ${link}`,
      cta: `"${title}" is almost here. ${link}`,
      sms: `"${title}" is on the way. ${link}`,
    };
  }
  return {
    announcement: `Listen to "${title}": ${link}`,
    cta: `Tap in for "${title}". ${link}`,
    sms: `Listen to "${title}": ${link}`,
  };
}

export function buildDistributionDrafts(input: {
  readonly releaseTitle: string;
  readonly releaseLink: string;
  readonly merchDropLink: string | null;
  readonly platform: ResolvedDesignPartnerConfig['socialAccount']['platform'];
  /** Defaults to wording that makes no claim about when the music came out. */
  readonly timing?: ReleaseTiming;
  readonly createdAt?: string;
}): ReleaseDistributionDrafts {
  const createdAt = input.createdAt ?? new Date().toISOString();
  const lines = buildReleaseLines(
    input.releaseTitle,
    input.releaseLink,
    input.timing ?? 'anytime'
  );
  const merchLine = input.merchDropLink
    ? `Shop the launch: ${input.merchDropLink}`
    : null;

  const posts: Pick<ReleaseDistributionDraft, 'variant' | 'body'>[] = [
    { variant: 'announcement', body: lines.announcement },
    ...(merchLine
      ? [
          {
            variant: 'merch_teaser' as const,
            body: `"${input.releaseTitle}" merch is ready. ${merchLine}`,
          },
        ]
      : []),
    { variant: 'listen_cta', body: lines.cta },
  ];

  const socialPosts: ReleaseDistributionDraft[] = posts.map(post => ({
    ...post,
    id: crypto.randomUUID(),
    channel: 'social_post',
    platform: input.platform,
    status: 'pending',
    createdAt,
  }));

  const smsDraft: ReleaseDistributionDraft = {
    id: crypto.randomUUID(),
    channel: 'sms',
    platform: 'sms',
    variant: 'sms_blast',
    body: merchLine ? `${lines.sms}. ${merchLine}` : lines.sms,
    status: 'pending',
    createdAt,
  };

  return {
    releaseLink: input.releaseLink,
    merchDropLink: input.merchDropLink,
    items: [...socialPosts, smsDraft],
  };
}

/** Returns null when the release has no page or streaming link that works. */
export async function generateDistributionDraftsForRun(input: {
  readonly stepOutputs: ReleaseToRevenueRunStepOutputs;
  readonly storeListing: ReleaseToRevenueStoreListing;
  readonly now?: Date;
}): Promise<ReleaseDistributionDrafts | null> {
  const { stepOutputs, storeListing } = input;
  const { release, designPartner } = stepOutputs;
  const [releaseLink, merchDropLink, facts] = await Promise.all([
    resolveReleaseLink(stepOutputs),
    resolveMerchDropLink(designPartner.creatorUsername, storeListing),
    loadReleaseTiming(stepOutputs, input.now ?? new Date()),
  ]);
  if (!releaseLink || !facts) return null;

  return buildDistributionDrafts({
    releaseTitle: release.title,
    releaseLink,
    merchDropLink,
    platform: designPartner.socialAccount.platform,
    timing: facts.timing,
    createdAt: stepOutputs.triggeredAt,
  });
}
