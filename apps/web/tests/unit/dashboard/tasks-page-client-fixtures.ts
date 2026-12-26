import { TASK_BOARD_STATUSES } from '@/lib/tasks/task-board';
import type { TaskBoardResult, TaskView } from '@/lib/tasks/types';

/** Tasks shared by the TasksPageClient tests. */
export const mockTask = {
  id: 'task-1',
  taskNumber: 1,
  creatorProfileId: 'profile-1',
  title:
    'Upload final master to distributor with long metadata review and delivery notes',
  description: 'Document the release handoff and delivery checklist.',
  status: 'done',
  priority: 'high',
  assigneeKind: 'human',
  assigneeUserId: null,
  agentType: null,
  agentStatus: 'approved',
  agentInput: null,
  agentOutput: null,
  agentError: null,
  dueAt: null,
  releaseId: 'release-1',
  releaseTitle: 'QA Release',
  parentTaskId: null,
  category: null,
  scheduledFor: null,
  startedAt: null,
  completedAt: new Date('2026-04-01T00:00:00.000Z'),
  position: 0,
  sourceTemplateId: null,
  metadata: null,
  mutationVersion: 7,
  createdAt: new Date('2026-04-01T00:00:00.000Z'),
  updatedAt: new Date('2026-04-01T00:00:00.000Z'),
} as const;

export const mockTaskTwo = {
  ...mockTask,
  id: 'task-2',
  taskNumber: 2,
  title: 'Confirm final DSP delivery checklist',
  description: 'Follow up on delivery status and confirm provider approval.',
  status: 'in_progress',
  agentStatus: 'drafting',
  priority: 'medium',
} as const satisfies TaskView;

export const mockJovieTask = {
  ...mockTask,
  id: 'task-jovie',
  taskNumber: 3,
  title: 'Review release plan in Jovie',
  description: 'Let Jovie review release positioning.',
  status: 'todo',
  agentStatus: 'queued',
  priority: 'low',
  assigneeKind: 'jovie',
  releaseId: null,
  releaseTitle: null,
} as const;

export const mockPitchTask = {
  ...mockTask,
  id: 'task-pitch',
  taskNumber: 4,
  title: 'Pitch to Spotify editorial playlists',
  status: 'todo',
  agentStatus: 'queued',
} as const satisfies TaskView;

export const mockTaskDescriptionHelper = {
  title: 'Press Release',
  intro: [
    'Start drafting your press release here, or tag @Jovie and ask her to draft a first pass for you.',
  ],
  bullets: [
    'What is being announced',
    'Why this release matters now',
    'Release date and key context',
  ],
  links: [
    {
      label: 'UnitedMasters Promote Tab',
      href: 'https://support.unitedmasters.com/hc/en-us/articles/4407142673299-How-do-I-promote-my-music-using-UnitedMasters',
    },
  ],
  footer: 'Keep it tight. One page is enough.',
} as const;

export const mockHelperTask = {
  ...mockTask,
  id: 'task-helper',
  taskNumber: 3,
  title: 'Draft press release',
  description: null,
  status: 'todo',
  priority: 'medium',
  category: 'Press',
  sourceTemplateId: 'template-press-release',
  metadata: {
    descriptionHelper: mockTaskDescriptionHelper,
  },
} as const;

export function createMockTaskBoardResult(
  tasks: ReadonlyArray<TaskView>
): TaskBoardResult {
  return {
    columns: TASK_BOARD_STATUSES.map(status => {
      const columnTasks = tasks.filter(task => task.status === status);
      return {
        status,
        tasks: columnTasks,
        totalCount: columnTasks.length,
        nextCursor: null,
      };
    }),
    totalCount: tasks.length,
  };
}
