import type { TaskView } from '@/lib/tasks/types';

/** Made-up artist and releases for Tasks stories, tests and screenshots. */
export const DEMO_TASKS_NOW = new Date('2027-01-11T12:00:00.000Z');

const DAY = 86_400_000;

function at(offsetDays: number): Date {
  return new Date(DEMO_TASKS_NOW.getTime() + offsetDays * DAY);
}

export function createDemoTask(
  overrides: Partial<TaskView> & Pick<TaskView, 'id' | 'title'>
): TaskView {
  return {
    taskNumber: 1,
    creatorProfileId: 'profile-demo',
    description: null,
    status: 'backlog',
    priority: 'medium',
    assigneeKind: 'human',
    assigneeUserId: null,
    agentType: null,
    agentStatus: 'idle',
    agentInput: null,
    agentOutput: null,
    agentError: null,
    releaseId: null,
    releaseTitle: null,
    releaseDate: null,
    releaseArtworkUrl: null,
    parentTaskId: null,
    category: null,
    dueAt: null,
    scheduledFor: null,
    startedAt: null,
    completedAt: null,
    position: 0,
    sourceTemplateId: null,
    metadata: null,
    mutationVersion: 1,
    createdAt: at(-60),
    updatedAt: at(-1),
    ...overrides,
  };
}

const FIRST_FROST = {
  releaseId: 'release-first-frost',
  releaseTitle: 'First Frost',
  releaseDate: at(5),
} as const;

const LIVE_VIDEO = {
  releaseId: 'release-night-ferry-live',
  releaseTitle: 'Night Ferry (Live)',
  releaseDate: at(-6),
} as const;

const OLDER_RELEASES = [
  {
    releaseId: 'release-paper-satellites',
    releaseTitle: 'Paper Satellites',
    releaseDate: new Date('2024-05-02T00:00:00.000Z'),
    count: 9,
  },
  {
    releaseId: 'release-low-sun',
    releaseTitle: 'Low Sun',
    releaseDate: new Date('2019-03-14T00:00:00.000Z'),
    count: 12,
  },
  {
    releaseId: 'release-night-ferry',
    releaseTitle: 'Night Ferry',
    releaseDate: new Date('2013-10-30T00:00:00.000Z'),
    count: 12,
  },
] as const;

export const DEMO_PITCH_TASK: TaskView = createDemoTask({
  id: 'yours-pitch',
  title: 'Approve the pitch for First Frost',
  ...FIRST_FROST,
  dueAt: at(0),
  agentStatus: 'awaiting_review',
  agentOutput: {
    summary:
      '"A cold, slow single for late drives. For fans of long intros and quiet endings."',
  },
});

export const DEMO_YOURS: readonly TaskView[] = [
  DEMO_PITCH_TASK,
  createDemoTask({
    id: 'yours-cover',
    title: 'Pick a cover for the live video',
    ...LIVE_VIDEO,
    dueAt: at(1),
    position: 1,
  }),
  createDemoTask({
    id: 'yours-set-time',
    title: 'Confirm the Copenhagen set time',
    category: 'show',
    dueAt: at(4),
    position: 2,
  }),
  createDemoTask({
    id: 'yours-reply',
    title: 'Reply to Anouk about dates',
    category: 'audience',
    position: 3,
  }),
];

export const DEMO_TIDAL_TASK: TaskView = createDemoTask({
  id: 'jovie-tidal',
  title: 'Finding Night Ferry on Tidal',
  assigneeKind: 'jovie',
  agentStatus: 'drafting',
  status: 'in_progress',
});

export const DEMO_JOVIE: readonly TaskView[] = [
  DEMO_TIDAL_TASK,
  createDemoTask({
    id: 'jovie-clip',
    title: 'Clip for Slow Weather',
    assigneeKind: 'jovie',
    dueAt: at(1),
    position: 1,
  }),
  createDemoTask({
    id: 'jovie-credits',
    title: 'Credits for Paper Satellites',
    assigneeKind: 'jovie',
    agentStatus: 'queued',
    position: 2,
  }),
];

export function createDemoOlderReleaseTasks(
  counts: readonly number[] = OLDER_RELEASES.map(release => release.count)
): TaskView[] {
  return OLDER_RELEASES.flatMap(({ count: _count, ...release }, releaseIndex) =>
    Array.from({ length: counts[releaseIndex] ?? 0 }, (_, index) =>
      createDemoTask({
        id: `${release.releaseId}-${index}`,
        title: `Launch step ${index + 1} for ${release.releaseTitle}`,
        ...release,
        position: index,
      })
    )
  );
}

export function createDemoDoneTasks(count: number): TaskView[] {
  return Array.from({ length: count }, (_, index) =>
    createDemoTask({
      id: `done-${index}`,
      title: `Finished step ${index + 1}`,
      status: 'done',
      completedAt: at(-1 - index),
      position: index,
    })
  );
}

/** Many open "Yours" tasks, to exercise the 8-row cap. */
export function createDemoManyYours(count: number): TaskView[] {
  return Array.from({ length: count }, (_, index) =>
    createDemoTask({
      id: `many-${index}`,
      title: `Check in with venue ${index + 1}`,
      category: 'show',
      dueAt: at(index),
      position: index,
    })
  );
}

/** The busy desk: this week's work plus 33 open tasks across old releases. */
export function createDemoBusyTasks(): TaskView[] {
  return [
    ...DEMO_YOURS,
    ...DEMO_JOVIE,
    ...createDemoOlderReleaseTasks(),
    ...createDemoDoneTasks(41),
  ];
}

/** Tim's stress case: 80 open tasks, most of them launch work from old releases. */
export function createDemoEightyOpenTasks(): TaskView[] {
  const older = createDemoOlderReleaseTasks([19, 24, 30]);
  return [...DEMO_YOURS, ...DEMO_JOVIE, ...older, ...createDemoDoneTasks(41)];
}
