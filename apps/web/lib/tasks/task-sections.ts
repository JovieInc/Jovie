import { compareTasksByBoardOrder } from './task-board';
import type { TaskView } from './types';

/** A release this many days past its release day is old work, not this week's. */
export const OLDER_RELEASE_AGE_DAYS = 30;

/** "Yours" shows this many rows before "Show all". */
export const YOURS_VISIBLE_LIMIT = 8;

const MS_PER_DAY = 86_400_000;

export interface OlderReleaseTaskGroup {
  readonly releaseId: string;
  readonly releaseTitle: string;
  readonly releaseDate: Date;
  readonly releaseArtworkUrl: string | null;
  readonly tasks: readonly TaskView[];
}

export interface TaskSections {
  readonly yours: readonly TaskView[];
  readonly assignedToJovie: readonly TaskView[];
  readonly jovie: readonly TaskView[];
  readonly olderReleases: readonly OlderReleaseTaskGroup[];
  readonly done: readonly TaskView[];
}

export function isTaskClosed(task: Readonly<Pick<TaskView, 'status'>>) {
  return task.status === 'done' || task.status === 'cancelled';
}

export function isJovieActive(
  task: Pick<TaskView, 'assigneeKind' | 'agentStatus' | 'status'>
) {
  return (
    task.assigneeKind === 'jovie' &&
    (task.agentStatus !== 'idle' || task.status === 'in_progress')
  );
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function startOfDay(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
}

function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / MS_PER_DAY);
}

export function isOlderReleaseTask(
  task: Readonly<TaskView>,
  now: Date
): boolean {
  const releaseDate = toDate(task.releaseDate);
  if (!task.releaseId || !releaseDate) return false;
  return daysBetween(releaseDate, now) > OLDER_RELEASE_AGE_DAYS;
}

function compareByDueThenBoardOrder(left: TaskView, right: TaskView): number {
  const leftDue = toDate(left.dueAt)?.getTime() ?? Number.POSITIVE_INFINITY;
  const rightDue = toDate(right.dueAt)?.getTime() ?? Number.POSITIVE_INFINITY;
  if (leftDue !== rightDue) return leftDue < rightDue ? -1 : 1;
  return compareTasksByBoardOrder(left, right);
}

function compareByMostRecentlyClosed(left: TaskView, right: TaskView): number {
  const leftClosed = (toDate(left.completedAt) ?? left.updatedAt).getTime();
  const rightClosed = (toDate(right.completedAt) ?? right.updatedAt).getTime();
  if (leftClosed !== rightClosed) return rightClosed - leftClosed;
  return compareTasksByBoardOrder(left, right);
}

/**
 * Splits the task list the way the artist reads it: what needs them, what
 * Jovie has in hand, old releases folded one line each, and closed work.
 */
export function buildTaskSections(
  tasks: ReadonlyArray<TaskView>,
  now: Date = new Date()
): TaskSections {
  const yours: TaskView[] = [];
  const assignedToJovie: TaskView[] = [];
  const jovie: TaskView[] = [];
  const done: TaskView[] = [];
  const olderByRelease = new Map<string, TaskView[]>();

  for (const task of tasks) {
    if (isTaskClosed(task)) {
      done.push(task);
    } else if (isOlderReleaseTask(task, now) && task.releaseId) {
      const group = olderByRelease.get(task.releaseId) ?? [];
      group.push(task);
      olderByRelease.set(task.releaseId, group);
    } else if (task.assigneeKind === 'jovie') {
      if (isJovieActive(task)) jovie.push(task);
      else assignedToJovie.push(task);
    } else {
      yours.push(task);
    }
  }

  const olderReleases = [...olderByRelease.entries()]
    .map(([releaseId, groupTasks]): OlderReleaseTaskGroup => {
      const [first] = groupTasks;
      return {
        releaseId,
        releaseTitle: first?.releaseTitle ?? '',
        releaseDate: toDate(first?.releaseDate) ?? now,
        releaseArtworkUrl: first?.releaseArtworkUrl ?? null,
        tasks: [...groupTasks].sort(compareTasksByBoardOrder),
      };
    })
    .sort(
      (left, right) =>
        right.releaseDate.getTime() - left.releaseDate.getTime() ||
        left.releaseId.localeCompare(right.releaseId)
    );

  return {
    yours: yours.sort(compareByDueThenBoardOrder),
    assignedToJovie: assignedToJovie.sort(compareByDueThenBoardOrder),
    jovie: jovie.sort(compareByDueThenBoardOrder),
    olderReleases,
    done: done.sort(compareByMostRecentlyClosed),
  };
}

/** The order rows appear on screen, for keyboard next/previous. */
/**
 * Tasks whose title or release contains every word of `query`, case- and
 * accent-insensitive. An empty query keeps every task.
 */
export function filterTasksByQuery(
  tasks: ReadonlyArray<TaskView>,
  query: string
): TaskView[] {
  const fold = (value: string) =>
    value.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase();
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...tasks];
  return tasks.filter(task => {
    const haystack = fold(`${task.title} ${task.releaseTitle ?? ''}`);
    return words.every(word => haystack.includes(word));
  });
}

export function flattenTaskSections(
  sections: TaskSections,
  options: Readonly<{
    showAllYours: boolean;
    openReleaseIds: ReadonlySet<string>;
    showDone: boolean;
  }>
): TaskView[] {
  const yours = options.showAllYours
    ? sections.yours
    : sections.yours.slice(0, YOURS_VISIBLE_LIMIT);
  return [
    ...yours,
    ...sections.assignedToJovie,
    ...sections.jovie,
    ...sections.olderReleases.flatMap(group =>
      options.openReleaseIds.has(group.releaseId) ? group.tasks : []
    ),
    ...(options.showDone ? sections.done : []),
  ];
}

const WEEKDAY_FORMAT = new Intl.DateTimeFormat('en-US', { weekday: 'long' });
const DAY_MONTH_FORMAT = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'long',
});
const DAY_MONTH_YEAR_FORMAT = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const RELEASE_DAY_FORMAT = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "May 2, 2024", or "January 16" within the current year. */
export function formatTaskDay(
  value: Date | string | null | undefined,
  now: Date = new Date()
): string | null {
  const date = toDate(value);
  if (!date) return null;
  return date.getFullYear() === now.getFullYear()
    ? DAY_MONTH_FORMAT.format(date)
    : DAY_MONTH_YEAR_FORMAT.format(date);
}

/**
 * The day a release came out. Release dates are calendar days stored at UTC
 * midnight, so they are read in UTC; local time shows the day before in the
 * Americas.
 */
export function formatReleaseDay(
  value: Date | string | null | undefined
): string | null {
  const date = toDate(value);
  return date ? RELEASE_DAY_FORMAT.format(date) : null;
}

/** "Today", "Tomorrow", "Friday", "3 days late", or a day for later dates. */
export function formatTaskWhen(
  value: Date | string | null | undefined,
  now: Date = new Date()
): string | null {
  const date = toDate(value);
  if (!date) return null;
  const days = daysBetween(now, date);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days < -1) return `${Math.abs(days)} days late`;
  if (days < 7) return WEEKDAY_FORMAT.format(date);
  return formatTaskDay(date, now);
}

const JOVIE_PROGRESS_LABELS = {
  queued: 'Starting soon',
  drafting: 'Working on it',
  awaiting_review: 'Ready for you',
  approved: 'Approved',
  failed: 'Needs a look',
} as const;

/** What Jovie is doing with a task, in the artist's words. */
export function describeJovieProgress(
  task: Readonly<Pick<TaskView, 'agentStatus' | 'dueAt'>>,
  now: Date = new Date()
): string {
  if (task.agentStatus !== 'idle') {
    return JOVIE_PROGRESS_LABELS[task.agentStatus];
  }
  return formatTaskWhen(task.dueAt, now) ?? 'In hand';
}
