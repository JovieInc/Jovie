import { describe, expect, it } from 'vitest';
import {
  createDemoBusyTasks,
  createDemoManyYours,
  createDemoTask,
  DEMO_TASKS_NOW,
} from './fixtures/task-sections';
import {
  buildTaskSections,
  describeJovieProgress,
  filterTasksByQuery,
  flattenTaskSections,
  formatReleaseDay,
  formatTaskDay,
  formatTaskWhen,
  OLDER_RELEASE_AGE_DAYS,
  YOURS_VISIBLE_LIMIT,
} from './task-sections';

const DAY = 86_400_000;
const now = DEMO_TASKS_NOW;

describe('buildTaskSections', () => {
  it('splits open work by owner and keeps old releases and closed work apart', () => {
    const sections = buildTaskSections(createDemoBusyTasks(), now);

    expect(sections.yours.map(task => task.id)).toEqual([
      'yours-pitch',
      'yours-cover',
      'yours-set-time',
      'yours-reply',
    ]);
    expect(sections.assignedToJovie.map(task => task.id)).toEqual([
      'jovie-clip',
    ]);
    expect(sections.jovie.map(task => task.id)).toEqual([
      'jovie-credits',
      'jovie-tidal',
    ]);
    expect(
      sections.olderReleases.map(group => [
        group.releaseTitle,
        group.tasks.length,
      ])
    ).toEqual([
      ['Paper Satellites', 9],
      ['Low Sun', 12],
      ['Night Ferry', 12],
    ]);
    expect(sections.done).toHaveLength(41);
    expect(sections.done[0]?.id).toBe('done-0');
  });

  it('keeps a release in this week until it is more than 30 days old', () => {
    const recent = createDemoTask({
      id: 'recent',
      title: 'Post the live video',
      releaseId: 'release-recent',
      releaseTitle: 'Recent',
      releaseDate: new Date(now.getTime() - OLDER_RELEASE_AGE_DAYS * DAY),
    });
    const old = createDemoTask({
      id: 'old',
      title: 'Post the old video',
      releaseId: 'release-old',
      releaseTitle: 'Old',
      releaseDate: new Date(now.getTime() - (OLDER_RELEASE_AGE_DAYS + 2) * DAY),
    });

    const sections = buildTaskSections([recent, old], now);

    expect(sections.yours.map(task => task.id)).toEqual(['recent']);
    expect(sections.olderReleases.map(group => group.releaseId)).toEqual([
      'release-old',
    ]);
  });

  it('keeps in-progress assignments live even with an idle agent', () => {
    const task = createDemoTask({
      id: 'mix',
      title: 'Mix a demo',
      assigneeKind: 'jovie',
      status: 'in_progress',
    });
    expect(buildTaskSections([task], now).jovie).toEqual([task]);
  });

  it('never mixes an old release with this week, even for Jovie tasks', () => {
    const jovieOld = createDemoTask({
      id: 'jovie-old',
      title: 'Re-pitch the old single',
      assigneeKind: 'jovie',
      releaseId: 'release-old',
      releaseTitle: 'Old',
      releaseDate: new Date('2019-01-01T00:00:00.000Z'),
    });

    const sections = buildTaskSections([jovieOld], now);

    expect(sections.jovie).toHaveLength(0);
    expect(sections.olderReleases[0]?.tasks.map(task => task.id)).toEqual([
      'jovie-old',
    ]);
  });
});

describe('flattenTaskSections', () => {
  it('follows what is on screen: capped Yours, open releases and the done list', () => {
    const tasks = [...createDemoManyYours(12), ...createDemoBusyTasks()];
    const sections = buildTaskSections(tasks, now);

    const collapsed = flattenTaskSections(sections, {
      showAllYours: false,
      openReleaseIds: new Set(),
      showDone: false,
    });
    expect(collapsed).toHaveLength(YOURS_VISIBLE_LIMIT + 3);

    const expanded = flattenTaskSections(sections, {
      showAllYours: true,
      openReleaseIds: new Set(['release-low-sun']),
      showDone: true,
    });
    expect(expanded).toHaveLength(16 + 3 + 12 + 41);
  });
});

describe('filterTasksByQuery', () => {
  const tasks = [
    createDemoTask({
      id: 'a',
      title: 'Approve the pitch',
      releaseTitle: 'First Frost',
    }),
    createDemoTask({ id: 'b', title: 'Café flyer', releaseTitle: null }),
    createDemoTask({
      id: 'c',
      title: 'Pick a cover',
      releaseTitle: 'Night Ferry',
    }),
  ];

  it('keeps every task for an empty or blank query', () => {
    expect(filterTasksByQuery(tasks, '   ').map(task => task.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('matches every word across title and release, ignoring case and accents', () => {
    expect(filterTasksByQuery(tasks, 'frost PITCH').map(t => t.id)).toEqual([
      'a',
    ]);
    expect(filterTasksByQuery(tasks, 'cafe').map(t => t.id)).toEqual(['b']);
    expect(filterTasksByQuery(tasks, 'ferry pitch')).toEqual([]);
  });
});

describe('task day labels', () => {
  it('shows the stored release day in every time zone', () => {
    expect(formatReleaseDay('2024-05-02T00:00:00.000Z')).toBe('May 2, 2024');
    expect(formatReleaseDay(null)).toBeNull();
  });

  it('reads relative days in words and older days as dates', () => {
    expect(formatTaskWhen(now, now)).toBe('Today');
    expect(formatTaskWhen(new Date(now.getTime() + DAY), now)).toBe('Tomorrow');
    expect(formatTaskWhen(new Date(now.getTime() - DAY), now)).toBe(
      'Yesterday'
    );
    expect(formatTaskWhen(new Date(now.getTime() - 3 * DAY), now)).toBe(
      '3 days late'
    );
    expect(formatTaskWhen(new Date('2027-01-15T12:00:00.000Z'), now)).toBe(
      'Friday'
    );
    expect(formatTaskWhen(null, now)).toBeNull();
    expect(formatTaskDay(new Date('2024-05-02T12:00:00.000Z'), now)).toBe(
      'May 2, 2024'
    );
    expect(formatTaskDay(new Date('2027-01-16T12:00:00.000Z'), now)).toBe(
      'January 16'
    );
  });

  it('says what Jovie is doing before falling back to when', () => {
    expect(
      describeJovieProgress({ agentStatus: 'drafting', dueAt: null }, now)
    ).toBe('Working on it');
    expect(
      describeJovieProgress(
        { agentStatus: 'idle', dueAt: new Date(now.getTime() + DAY) },
        now
      )
    ).toBe('Tomorrow');
    expect(
      describeJovieProgress({ agentStatus: 'idle', dueAt: null }, now)
    ).toBe('In hand');
  });
});
