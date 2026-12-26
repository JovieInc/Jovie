import type { ReleaseViewModel } from '@/lib/discography/types';

export const HOME_ACTIVITY = {
  heading: 'Since yesterday',
  subscribers: 'New people',
  clicks: 'Visits to your links',
} as const;

export interface HomeLeadRelease {
  readonly id: string;
  readonly title: string;
  readonly artworkUrl?: string;
  readonly releaseDate?: string;
  readonly daysUntil?: number;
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
  readonly lead: HomeLeadRelease | null;
  readonly waiting: readonly HomeRow[];
  readonly jovieDoing: readonly HomeRow[];
  readonly sinceYesterday: readonly HomeStat[];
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
    .filter(release => (release.weeklyStreams ?? 0) > 0)
    .toSorted((a, b) => (b.weeklyStreams ?? 0) - (a.weeklyStreams ?? 0))[0];
  const lead =
    mostOpened ??
    released.toSorted((a, b) => releaseTime(b) - releaseTime(a))[0];
  if (!lead) return null;

  return {
    id: lead.id,
    title: lead.title,
    artworkUrl: lead.artworkUrl,
    releaseDate: lead.releaseDate,
    smartLinkPath: lead.smartLinkPath,
    weeklyClicks:
      lead.weeklyStreams && lead.weeklyStreams > 0
        ? lead.weeklyStreams
        : undefined,
  };
}

const MS_PER_DAY = 86_400_000;

/** Catalog dates are UTC calendar dates, including date-only imports. */
export function nextHomeRelease(
  releases: readonly ReleaseViewModel[],
  now: Date
) {
  const today = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const next = releases
    .filter(
      release =>
        !release.deletedAt &&
        release.status !== 'draft' &&
        releaseTime(release) >= today + MS_PER_DAY
    )
    .toSorted((a, b) => releaseTime(a) - releaseTime(b))[0];
  if (!next) return null;
  return {
    id: next.id,
    title: next.title,
    artworkUrl: next.artworkUrl,
    releaseDate: next.releaseDate,
    smartLinkPath: next.smartLinkPath,
    daysUntil: Math.floor((releaseTime(next) - today) / MS_PER_DAY),
  };
}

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
