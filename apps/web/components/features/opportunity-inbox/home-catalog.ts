import type { ReleaseViewModel } from '@/lib/discography/types';

export interface HomeLeadRelease {
  readonly id: string;
  readonly title: string;
  readonly artworkUrl?: string;
  readonly releaseDate?: string;
  readonly visitorBlocker?: ReleaseViewModel['visitorBlocker'];
  readonly smartLinkPath: string;
  /** Non-bot smart-link clicks in the trailing 7 days; absent when none. */
  readonly weeklyClicks?: number;
}

export interface HomeRow {
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
}

export interface HomeStat {
  readonly id: string;
  readonly label: string;
  readonly value: number;
}

export interface HomeCatalog {
  readonly lead: HomeLeadRelease;
  readonly waiting: readonly HomeRow[];
  readonly jovieDoing: readonly HomeRow[];
  readonly last30Days: readonly HomeStat[];
}

function releaseTime(release: Pick<ReleaseViewModel, 'releaseDate'>): number {
  const time = release.releaseDate ? Date.parse(release.releaseDate) : NaN;
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

/** The catalog leads Home: the most opened release this week, else the
 * newest one out. Drafts, archived rows and future dates never lead here.
 */
export function selectHomeLeadRelease(
  releases: readonly ReleaseViewModel[],
  now: Date
): HomeLeadRelease | null {
  const released = releases.filter(
    release =>
      !release.deletedAt &&
      release.status === 'released' &&
      releaseTime(release) <= now.getTime()
  );
  if (released.length === 0) return null;

  const mostOpened = released
    .flatMap(release =>
      typeof release.weeklyStreams === 'number' && release.weeklyStreams > 0
        ? [{ release, clicks: release.weeklyStreams }]
        : []
    )
    .toSorted((a, b) => b.clicks - a.clicks)[0]?.release;
  const lead =
    mostOpened ??
    released.toSorted((a, b) => releaseTime(b) - releaseTime(a))[0];
  if (!lead) return null;

  return {
    id: lead.id,
    title: lead.title,
    artworkUrl: lead.artworkUrl,
    releaseDate: lead.releaseDate,
    visitorBlocker: lead.visitorBlocker,
    smartLinkPath: lead.isPublicLink ? lead.smartLinkPath : '',
    weeklyClicks:
      lead.weeklyStreams && lead.weeklyStreams > 0
        ? lead.weeklyStreams
        : undefined,
  };
}

/** A planned release means Home is not in the nothing-planned case. */
export function hasPlannedRelease(
  releases: readonly ReleaseViewModel[],
  now: Date
): boolean {
  return releases.some(
    release =>
      !release.deletedAt &&
      (release.status === 'scheduled' ||
        (release.status !== 'draft' && releaseTime(release) > now.getTime()))
  );
}

const MS_PER_DAY = 86_400_000;

function startOfDay(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
}

/** Today, Tomorrow, a weekday within the week, else a short date. */
export function formatHomeDue(
  dueAt: Date | string | null | undefined,
  now: Date,
  locale?: string
): string | undefined {
  if (!dueAt) return undefined;
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return undefined;
  const days = Math.round((startOfDay(due) - startOfDay(now)) / MS_PER_DAY);
  if (days < 0) return 'Overdue';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days < 7) {
    return new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(due);
  }
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
  }).format(due);
}

/** Real numbers only: a missing or zero count is left out, never shown. */
export function buildHomeStats(
  counts: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly value: number | undefined;
  }>
): HomeStat[] {
  return counts.flatMap(count =>
    count.value && count.value > 0
      ? [{ id: count.id, label: count.label, value: count.value }]
      : []
  );
}
