import { Circle, CircleDashed, type LucideIcon, XCircle } from 'lucide-react';
import { sanitizeTaskDueAt } from '@/lib/tasks/task-due-date';
import type {
  TaskAgentStatus,
  TaskAssigneeKind,
  TaskPriority,
  TaskStatus,
  TaskView,
} from '@/lib/tasks/types';
import type { AccentPaletteName } from '@/lib/ui/accent-palette';
import { capitalizeFirst } from '@/lib/utils/string-utils';

export interface TaskVisualStage {
  readonly label: string;
  readonly percent: 0 | 25 | 50 | 75 | 100;
  readonly accent: AccentPaletteName;
  readonly icon: LucideIcon;
  readonly isTerminal: boolean;
}

export interface TaskPriorityMeta {
  readonly label: string;
  readonly accent: AccentPaletteName;
}

export interface TaskAssigneeMeta {
  readonly label: string;
  readonly avatarName: string;
  readonly accent: AccentPaletteName;
}

export interface TaskStatusVisual {
  readonly label: string;
  readonly accent: AccentPaletteName;
  readonly icon: LucideIcon;
  readonly filled: boolean;
}

export interface TaskPriorityVisual {
  readonly label: string;
  readonly accent: AccentPaletteName;
  readonly bars: number;
}

/** Shared guardrail for task status copy across list, board, and detail surfaces. */
export const TASK_STATUS_LABEL_CLASSNAME = 'whitespace-nowrap';

const TASK_VISUAL_STAGE_META: Record<
  TaskStatus,
  (agentStatus: TaskAgentStatus) => TaskVisualStage
> = {
  backlog: () => ({
    label: 'Not Started',
    percent: 0,
    accent: 'gray',
    icon: CircleDashed,
    isTerminal: false,
  }),
  todo: () => ({
    label: 'Not Started',
    percent: 25,
    accent: 'blue',
    icon: CircleDashed,
    isTerminal: false,
  }),
  in_progress: agentStatus =>
    agentStatus === 'awaiting_review' || agentStatus === 'approved'
      ? {
          label: 'In Progress',
          percent: 75,
          accent: 'orange',
          icon: Circle,
          isTerminal: false,
        }
      : {
          label: 'In Progress',
          percent: 50,
          accent: 'blue',
          icon: Circle,
          isTerminal: false,
        },
  done: () => ({
    label: 'Done',
    percent: 100,
    accent: 'green',
    icon: Circle,
    isTerminal: true,
  }),
  cancelled: () => ({
    label: 'Cancelled',
    percent: 0,
    accent: 'gray',
    icon: XCircle,
    isTerminal: true,
  }),
};

const TASK_STATUS_VISUALS: Record<TaskStatus, TaskStatusVisual> = {
  backlog: {
    label: 'Backlog',
    accent: 'gray',
    icon: CircleDashed,
    filled: false,
  },
  todo: {
    label: 'Todo',
    accent: 'blue',
    icon: CircleDashed,
    filled: false,
  },
  in_progress: {
    label: 'In Progress',
    accent: 'blue',
    icon: Circle,
    filled: false,
  },
  done: {
    label: 'Done',
    accent: 'green',
    icon: Circle,
    filled: true,
  },
  cancelled: {
    label: 'Cancelled',
    accent: 'gray',
    icon: XCircle,
    filled: false,
  },
};

const TASK_PRIORITY_META: Record<TaskPriority, TaskPriorityVisual> = {
  urgent: { label: 'Urgent', accent: 'red', bars: 4 },
  high: { label: 'High', accent: 'orange', bars: 3 },
  medium: { label: 'Medium', accent: 'purple', bars: 2 },
  low: { label: 'Low', accent: 'teal', bars: 1 },
  none: { label: 'None', accent: 'gray', bars: 0 },
};

export function getTaskStageVisual(
  status: TaskStatus,
  agentStatus: TaskAgentStatus
): TaskVisualStage {
  return TASK_VISUAL_STAGE_META[status](agentStatus);
}

export function getTaskStatusVisual(status: TaskStatus): TaskStatusVisual {
  return TASK_STATUS_VISUALS[status];
}

export function getTaskPriorityVisual(
  priority: TaskPriority
): TaskPriorityVisual {
  return TASK_PRIORITY_META[priority];
}

/**
 * Assignee chips always resolve from `assigneeKind` only.
 * Never bind release/song titles (or display names) into the chip label —
 * GH-12331: wrong field binding showed "Take Me Over" etc. as the assignee.
 * The optional `artistName` arg is retained for call-site compatibility and ignored.
 */
export function getTaskAssigneeVisual(
  assigneeKind: TaskAssigneeKind,
  _artistName?: string | null
): TaskAssigneeMeta {
  if (assigneeKind === 'jovie') {
    return {
      label: 'Jovie',
      avatarName: 'Jovie',
      accent: 'purple',
    };
  }

  return {
    label: 'Me',
    avatarName: 'Me',
    accent: 'blue',
  };
}

// DEPRECATION: use getTaskStageVisual instead.
export const getTaskVisualStage = getTaskStageVisual;

export function getTaskPriorityMeta(
  priority: TaskPriority
): TaskPriorityMeta | null {
  const visual = getTaskPriorityVisual(priority);
  return priority === 'none'
    ? null
    : {
        label: visual.label,
        accent: visual.accent,
      };
}

// DEPRECATION: use getTaskAssigneeVisual instead.
export const getTaskAssigneeMeta = getTaskAssigneeVisual;

/**
 * Agent statuses where Jovie is actively working the task. These drive
 * the inline "agent working" glyph on the row so a returning user can
 * see at a glance which queue items have a live thread. Terminal states
 * (idle/approved/failed) are excluded — the glyph signals *in-flight*
 * work, not history.
 */
const ACTIVE_AGENT_STATUSES = new Set<TaskAgentStatus>([
  'queued',
  'drafting',
  'awaiting_review',
]);

export function isTaskAgentWorking(
  assigneeKind: TaskAssigneeKind,
  status: TaskStatus,
  agentStatus: TaskAgentStatus
): boolean {
  return (
    assigneeKind === 'jovie' &&
    status === 'in_progress' &&
    ACTIVE_AGENT_STATUSES.has(agentStatus)
  );
}

/**
 * Presentational label for a task category (design / lyric / video /
 * distribution …). Categories are free-form strings on the task record;
 * this normalizes whitespace and Title-Cases the first word for display
 * per the UI casing rules. Returns null when the category is absent or
 * blank so callers can render nothing without a layout placeholder.
 */
export function getTaskCategoryLabel(
  category: string | null | undefined
): string | null {
  const trimmed = category?.trim();
  if (!trimmed) return null;
  return capitalizeFirst(trimmed);
}

/** Where Reopen Task sends a done or cancelled task. */
export const REOPENED_TASK_STATUS = 'todo' satisfies TaskStatus;

export function isTaskClosed(task: Pick<TaskView, 'status'>): boolean {
  return task.status === 'done' || task.status === 'cancelled';
}

const JOVIE_AGENT_STATUS_PHRASE: Partial<Record<TaskAgentStatus, string>> = {
  queued: 'Starting soon',
  drafting: 'Working on it',
  awaiting_review: 'Waiting for you',
  failed: 'Needs a look',
};

/**
 * The quiet second column of a task line: what Jovie is doing right now for
 * an open Jovie task, otherwise what the task belongs to (its release, then
 * its category).
 */
export function getTaskContextLabel(
  task: Pick<
    TaskView,
    'assigneeKind' | 'status' | 'agentStatus' | 'releaseTitle' | 'category'
  >
): string | null {
  if (task.assigneeKind === 'jovie' && !isTaskClosed(task)) {
    const phrase = JOVIE_AGENT_STATUS_PHRASE[task.agentStatus];
    if (phrase) return phrase;
  }
  return task.releaseTitle?.trim() || getTaskCategoryLabel(task.category);
}

const MS_PER_DAY = 86_400_000;

function startOfLocalDay(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
}

/**
 * When a task is due, in words: Today, Tomorrow, Yesterday, a weekday for
 * the coming week, otherwise a short date. Null when there is no actionable
 * due date.
 */
export function getTaskWhenLabel(
  dueAt: Date | string | null | undefined,
  now: Date = new Date()
): string | null {
  const due = sanitizeTaskDueAt(dueAt, { now });
  if (!due) return null;

  const days = Math.round(
    (startOfLocalDay(due) - startOfLocalDay(now)) / MS_PER_DAY
  );
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  if (days > 1 && days < 7) {
    return due.toLocaleDateString('en-US', { weekday: 'long' });
  }
  return due.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(due.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

export type ReleasePanelStatus = 'loading' | 'error' | 'empty';

/** Recovery state of the release rail while a task's release is not loaded. */
export function getReleasePanelStatus(query: {
  readonly isError: boolean;
  readonly isLoading: boolean;
}): ReleasePanelStatus {
  if (query.isError) return 'error';
  return query.isLoading ? 'loading' : 'empty';
}
