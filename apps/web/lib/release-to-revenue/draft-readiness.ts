import 'server-only';

import { getReleaseForProfileById } from '@/lib/discography/queries';
import { checkLink } from './link-check';
import type {
  DistributionDraftHold,
  ReleaseDistributionDraft,
  ReleaseToRevenueRunStepOutputs,
} from './types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** How long after release day a post may still call the music new. */
export const NEW_RELEASE_WINDOW_DAYS = 14;

/**
 * `anytime` covers older releases and releases with no date: the only wording
 * that stays true for them makes no claim about when the music came out.
 */
export type ReleaseTiming = 'upcoming' | 'new' | 'anytime';

export type ReleaseTimingFacts =
  | { readonly timing: 'upcoming' | 'new'; readonly releaseDate: Date }
  | { readonly timing: 'anytime'; readonly releaseDate: Date | null };

const SAYS_NEW = /\b(?:out now|is live|new music|just (?:released|dropped))\b/i;
const SAYS_UPCOMING = /\b(?:on the way|almost here)\b/i;
const SAYS_LISTEN = /\blisten\b/i;

export function resolveReleaseTiming(
  releaseDate: Date | string | null | undefined,
  now: Date
): ReleaseTimingFacts {
  const date = releaseDate ? new Date(releaseDate) : null;
  if (!date || Number.isNaN(date.getTime())) {
    return { timing: 'anytime', releaseDate: null };
  }

  const ageMs = now.getTime() - date.getTime();
  if (ageMs < 0) return { timing: 'upcoming', releaseDate: date };
  return {
    timing: ageMs <= NEW_RELEASE_WINDOW_DAYS * MS_PER_DAY ? 'new' : 'anytime',
    releaseDate: date,
  };
}

/**
 * Read the release date live, so a date moved after the run started counts.
 * A manual trigger has no catalog row; the artist declared it new that day.
 * Returns null when the catalog release is gone.
 */
export async function loadReleaseTiming(
  stepOutputs: ReleaseToRevenueRunStepOutputs,
  now: Date
): Promise<ReleaseTimingFacts | null> {
  if (!stepOutputs.releaseId) {
    return resolveReleaseTiming(stepOutputs.triggeredAt, now);
  }

  const release = await getReleaseForProfileById(
    stepOutputs.designPartner.creatorProfileId,
    stepOutputs.releaseId,
    { includeDrafts: true }
  );
  return release ? resolveReleaseTiming(release.releaseDate, now) : null;
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(date);
}

function findTimingProblem(
  body: string,
  title: string,
  { timing, releaseDate }: ReleaseTimingFacts
): string | null {
  const words = body.replaceAll(`"${title}"`, '');

  if (timing === 'upcoming') {
    if (!SAYS_NEW.test(words) && !SAYS_LISTEN.test(words)) return null;
    return `This draft says "${title}" is out, but its release date is ${formatDate(releaseDate)}.`;
  }

  if (SAYS_UPCOMING.test(words)) {
    return `This draft says "${title}" is not out yet, but it is.`;
  }

  if (timing === 'anytime' && SAYS_NEW.test(words)) {
    return releaseDate
      ? `This draft says "${title}" is new, but it came out on ${formatDate(releaseDate)}.`
      : `This draft says "${title}" is new, but it has no release date to confirm that.`;
  }

  return null;
}

function extractLinks(body: string): string[] {
  const links = body.match(/https?:\/\/\S+/g) ?? [];
  return [...new Set(links.map(link => link.replace(/[.,;:!?)]+$/, '')))];
}

function holdAt(
  now: Date,
  code: DistributionDraftHold['code'],
  reason: string
): DistributionDraftHold {
  return { code, reason, checkedAt: now.toISOString() };
}

/**
 * The checks that need no network: the release still exists and the draft's
 * timing words match its date. `facts` is null when the release is gone.
 */
export function findDraftTimingHold(input: {
  readonly draft: ReleaseDistributionDraft;
  readonly title: string;
  readonly facts: ReleaseTimingFacts | null;
  readonly now: Date;
}): DistributionDraftHold | null {
  const { draft, title, facts, now } = input;
  if (!facts) {
    return holdAt(
      now,
      'release-missing',
      `"${title}" is no longer in your catalog. Nothing was sent. Reject this draft.`
    );
  }

  const timingProblem = findTimingProblem(draft.body, title, facts);
  if (timingProblem) {
    return holdAt(
      now,
      'timing-out-of-date',
      `${timingProblem} Nothing was sent. Reject this draft.`
    );
  }

  return null;
}

/**
 * Decide whether a draft is still true at the moment it would be sent. Returns
 * the hold to record, or null when the draft may go out.
 */
export async function findDraftHold(input: {
  readonly draft: ReleaseDistributionDraft;
  readonly stepOutputs: ReleaseToRevenueRunStepOutputs;
  readonly now?: Date;
}): Promise<DistributionDraftHold | null> {
  const { draft, stepOutputs } = input;
  const now = input.now ?? new Date();

  const timingHold = findDraftTimingHold({
    draft,
    title: stepOutputs.release.title,
    facts: await loadReleaseTiming(stepOutputs, now),
    now,
  });
  if (timingHold) return timingHold;

  const links = extractLinks(draft.body);
  const results = await Promise.all(links.map(checkLink));

  const broken = links.find((_, index) => results[index] === 'broken');
  if (broken) {
    return holdAt(
      now,
      'link-broken',
      `${broken} does not open a working page. Nothing was sent. Approve again once the page works, or reject this draft.`
    );
  }

  const unknown = links.find((_, index) => results[index] === 'unknown');
  if (unknown) {
    return holdAt(
      now,
      'link-unchecked',
      `We could not confirm that ${unknown} works. Nothing was sent. Try approving again in a few minutes.`
    );
  }

  return null;
}
