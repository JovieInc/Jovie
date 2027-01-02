import {
  canonicalPath,
  descriptionTooLong,
  JOVIE_SMART_LINK_HOSTS,
  parseHttpUrl,
  type YouTubeLinkPlan,
} from './link-inspect';
import { scanVideoLinks, type VideoLink } from './link-scan';

/**
 * One description edit reads (1), writes (50) and reads back (1). Every link
 * in a video changes in that one edit, so the cost is per video, not per link.
 */
export const YOUTUBE_SWAP_UNITS_PER_VIDEO = 52;
/** Google's default for the whole project: every Jovie creator shares it. */
export const YOUTUBE_DAILY_UNITS = 10_000;

export function videosSwappablePerDay(unitsLeft = YOUTUBE_DAILY_UNITS): number {
  return Math.max(0, Math.floor(unitsLeft / YOUTUBE_SWAP_UNITS_PER_VIDEO));
}

export interface VideoLinkTarget {
  /** The exact link in the description this was resolved from. */
  readonly raw: string;
  /**
   * Identity the resolver read the song from. It must equal the scanned
   * link's own identity, so two songs with one title can't trade places.
   * Null only for a link whose destination the creator confirmed.
   */
  readonly sourceKey: string | null;
  readonly jovieUrl: string;
  /** The Jovie page opens one app directly for `?dsp=`. */
  readonly opensService?: boolean;
  readonly confirmedByCreator?: boolean;
}

export interface VideoLinkChange {
  readonly start: number;
  readonly before: string;
  readonly after: string;
}

export type VideoLinkSwapBlock =
  | 'description-too-long'
  | 'wrong-song'
  | 'not-a-jovie-link'
  | 'unconfirmed'
  | 'protected-link'
  | 'link-not-found'
  | 'other-text-changed';

export type VideoLinkSwapPlan =
  | {
      readonly ok: true;
      readonly current: string;
      readonly proposed: string;
      readonly changes: readonly VideoLinkChange[];
      readonly kept: readonly VideoLink[];
    }
  | {
      readonly ok: false;
      readonly reason: VideoLinkSwapBlock;
      readonly raw: string | null;
    };

const APP_PATH = /^\/(?:app|api|auth|login|signup)(?:\/|$)/i;

function jovieDestination(value: string): URL | null {
  const url = parseHttpUrl(value);
  if (!url || url.protocol !== 'https:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (!(JOVIE_SMART_LINK_HOSTS as readonly string[]).includes(host))
    return null;
  const path = canonicalPath(url.pathname);
  return path === '/' || APP_PATH.test(path) ? null : url;
}

function replacement(
  link: VideoLink,
  target: VideoLinkTarget,
  destination: URL
): string {
  const next = new URL(destination);
  if (target.opensService && link.service && !next.searchParams.has('dsp'))
    next.searchParams.set('dsp', link.service);
  // Campaign tags are the creator's own bookkeeping, so they travel along.
  parseHttpUrl(link.raw)?.searchParams.forEach((value, key) => {
    if (key.toLowerCase().startsWith('utm_') && !next.searchParams.has(key))
      next.searchParams.set(key, value);
  });
  return next.toString();
}

/** Undo the edits from the proposal; anything else that moved shows up here. */
export function onlyTheseLinksChanged(
  current: string,
  proposed: string,
  changes: readonly VideoLinkChange[]
): boolean {
  let restored = proposed;
  let shift = 0;
  for (const change of [...changes].sort((a, b) => a.start - b.start)) {
    if (current.slice(change.start).startsWith(change.before) === false)
      return false;
    const at = change.start + shift;
    if (proposed.slice(at, at + change.after.length) !== change.after)
      return false;
    restored =
      restored.slice(0, change.start) +
      change.before +
      restored.slice(change.start + change.after.length);
    shift += change.after.length - change.before.length;
  }
  return restored === current;
}

/**
 * Plan one edit for one video: every resolved link changes at its exact
 * position, and nothing else in the description does. Any doubt about any
 * link blocks the whole edit, because the creator approves the whole text.
 */
export function planVideoLinkSwap(input: {
  readonly description: string;
  readonly targets: readonly VideoLinkTarget[];
}): VideoLinkSwapPlan {
  const current = input.description;
  const links = scanVideoLinks(current);
  const targets = new Map(input.targets.map(target => [target.raw, target]));
  for (const target of targets.values()) {
    if (!links.some(link => link.raw === target.raw))
      return { ok: false, reason: 'link-not-found', raw: target.raw };
  }
  const changes: VideoLinkChange[] = [];
  const kept: VideoLink[] = [];
  for (const link of links) {
    const target = targets.get(link.raw);
    if (!target) {
      kept.push(link);
      continue;
    }
    const block = (reason: VideoLinkSwapBlock): VideoLinkSwapPlan => ({
      ok: false,
      reason,
      raw: link.raw,
    });
    if (link.treatment === 'keep' || link.treatment === 'already')
      return block('protected-link');
    if (link.treatment === 'swap' && target.sourceKey !== link.sourceKey)
      return block('wrong-song');
    if (link.treatment === 'ask' && !target.confirmedByCreator)
      return block('unconfirmed');
    const destination = jovieDestination(target.jovieUrl);
    if (!destination) return block('not-a-jovie-link');
    changes.push({
      start: link.start,
      before: link.raw,
      after: replacement(link, target, destination),
    });
  }
  let proposed = current;
  for (const change of [...changes].reverse()) {
    proposed =
      proposed.slice(0, change.start) +
      change.after +
      proposed.slice(change.start + change.before.length);
  }
  if (!onlyTheseLinksChanged(current, proposed, changes))
    return { ok: false, reason: 'other-text-changed', raw: null };
  if (descriptionTooLong(proposed))
    return { ok: false, reason: 'description-too-long', raw: null };
  return { ok: true, current, proposed, changes, kept };
}

/**
 * The same plan in the shape the approved-write path reads, so a swap goes
 * through its approval, version check, read-back and restore unchanged.
 */
export function swapAsLinkPlan(
  description: string,
  targets: readonly VideoLinkTarget[]
): YouTubeLinkPlan {
  const expectedUrl = targets[0]?.jovieUrl ?? '';
  const base = {
    currentDescription: description,
    proposedDescription: description,
    expectedUrl,
    preservedDestination: null,
    existingUrl: null,
    existingQuery: null,
    blockedReason: null,
    action: 'none',
  } as const;
  const links = scanVideoLinks(description);
  const waiting = targets.filter(t => links.some(l => l.raw === t.raw));
  const placed = targets.every(target => {
    const want = jovieDestination(target.jovieUrl);
    return links.some(link => {
      const have = parseHttpUrl(link.raw);
      return (
        want &&
        have &&
        want.hostname === have.hostname &&
        canonicalPath(want.pathname) === canonicalPath(have.pathname)
      );
    });
  });
  if (targets.length && !waiting.length && placed)
    return {
      ...base,
      status: 'verified',
      nextAction: 'No change. These links already go through Jovie.',
      blockedReason: 'duplicate',
    };
  const plan = planVideoLinkSwap({ description, targets });
  if (!plan.ok)
    return {
      ...base,
      status: 'unknown',
      nextAction: 'Needs review. These links could not be swapped safely.',
      blockedReason:
        plan.reason === 'description-too-long' ? 'description-too-long' : null,
    };
  return {
    ...base,
    status: 'stale',
    action: plan.changes.length ? 'replace' : 'none',
    nextAction: `Preview swap of ${plan.changes.length} links.`,
    proposedDescription: plan.proposed,
  };
}
