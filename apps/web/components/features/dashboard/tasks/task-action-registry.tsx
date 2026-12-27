import { addDays, isAfter, startOfDay } from 'date-fns';
import { CalendarDays } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ContextMenuItemType } from '@/components/organisms/table';
import { TASK_RELEASE_DAY } from '@/lib/creator/segment-registry';
import type {
  TaskAssigneeKind,
  TaskPriority,
  TaskStatus,
  TaskView,
} from '@/lib/tasks/types';

export const TASK_DATE_TITLE = 'Pick a Date';
export const TASK_STATUS_OPTIONS = [
  ['backlog', 'Backlog'],
  ['todo', 'Todo'],
  ['in_progress', 'In Progress'],
  ['done', 'Done'],
  ['cancelled', 'Cancelled'],
] as const satisfies ReadonlyArray<readonly [TaskStatus, string]>;

export const TASK_PRIORITY_OPTIONS = [
  ['urgent', 'Urgent'],
  ['high', 'High'],
  ['medium', 'Medium'],
  ['low', 'Low'],
  ['none', 'None'],
] as const satisfies ReadonlyArray<readonly [TaskPriority, string]>;

export const TASK_ASSIGNEE_OPTIONS = [
  ['human', 'Me'],
  ['jovie', 'Jovie'],
] as const satisfies ReadonlyArray<readonly [TaskAssigneeKind, string]>;

interface TaskActionHandlers<T> {
  readonly onOpenRelease?: (task: T) => void;
  readonly onUpdateDue: (id: string, dueAt: Date | null) => void;
  readonly onPickDate: (task: T) => void;
  readonly onRequestDelete: (task: T) => void;
  readonly onUpdateStatus: (taskId: string, status: TaskStatus) => void;
  readonly onUpdatePriority: (taskId: string, priority: TaskPriority) => void;
  readonly onUpdateAssignee: (
    taskId: string,
    assigneeKind: TaskAssigneeKind
  ) => void;
}

interface TaskActionVisuals {
  readonly openRelease: ReactNode;
  readonly deleteTask: ReactNode;
  readonly status: (status: TaskStatus) => ReactNode;
  readonly priority: (priority: TaskPriority) => ReactNode;
  readonly assignee: (assigneeKind: TaskAssigneeKind) => ReactNode;
}

type MenuTask = Pick<
  TaskView,
  | 'id'
  | 'status'
  | 'priority'
  | 'assigneeKind'
  | 'dueAt'
  | 'releaseId'
  | 'releaseDate'
>;

export function buildTaskActionMenuItems<T extends MenuTask>({
  task,
  handlers,
  visuals,
}: Readonly<{
  task: T;
  handlers: TaskActionHandlers<T>;
  visuals?: TaskActionVisuals;
}>): ContextMenuItemType[] {
  const done = task.status === 'done';
  const today = startOfDay(new Date());
  const due = (id: string, label: string, value: Date | null) => ({
    kind: 'task' as const,
    id,
    label,
    onClick: () => handlers.onUpdateDue(task.id, value),
  });
  const dates: ContextMenuItemType[] = [
    due('tomorrow', 'Tomorrow', addDays(today, 1)),
    due('next-week', 'Next Week', addDays(today, 7)),
  ];
  if (
    task.releaseId &&
    task.releaseDate &&
    isAfter(startOfDay(task.releaseDate), today)
  )
    dates.push(
      due('release-day', TASK_RELEASE_DAY.text, new Date(task.releaseDate))
    );
  dates.push({
    kind: 'task',
    id: 'pick-date',
    label: TASK_DATE_TITLE + '…',
    onClick: () => handlers.onPickDate(task),
  });
  if (task.dueAt) dates.push(due('no-date', 'No Date', null));
  const items: ContextMenuItemType[] = [
    {
      kind: 'task',
      id: done ? 'reopen' : 'mark-done',
      label: done ? 'Reopen' : 'Mark Done',
      icon: visuals?.status(done ? 'backlog' : 'done'),
      onClick: () =>
        handlers.onUpdateStatus(task.id, done ? 'backlog' : 'done'),
    },
    {
      id: 'change-assignee',
      label: 'Assign To',
      icon: visuals?.assignee(task.assigneeKind),
      items: TASK_ASSIGNEE_OPTIONS.map(([kind, label]) => ({
        kind: 'task',
        id: 'assignee-' + kind,
        label,
        icon: visuals?.assignee(kind),
        onClick: () => handlers.onUpdateAssignee(task.id, kind),
      })),
    },
    { id: 'due', label: 'Due', icon: <CalendarDays />, items: dates },
    {
      id: 'change-priority',
      label: 'Priority',
      icon: visuals?.priority(task.priority),
      items: TASK_PRIORITY_OPTIONS.map(([value, label]) => ({
        kind: 'task',
        id: 'priority-' + value,
        label,
        icon: visuals?.priority(value),
        onClick: () => handlers.onUpdatePriority(task.id, value),
      })),
    },
    {
      id: 'change-status',
      label: 'Status',
      icon: visuals?.status(task.status),
      items: TASK_STATUS_OPTIONS.map(([value, label]) => ({
        kind: 'task',
        id: 'status-' + value,
        label,
        icon: visuals?.status(value),
        onClick: () => handlers.onUpdateStatus(task.id, value),
      })),
    },
  ];
  const { onOpenRelease } = handlers;
  if (task.releaseId && onOpenRelease)
    items.push({
      kind: 'task',
      id: 'open-release',
      label: 'Open Release',
      icon: visuals?.openRelease,
      onClick: () => onOpenRelease(task),
    });
  items.push(
    { type: 'separator' },
    {
      kind: 'task',
      id: 'delete-task',
      label: 'Delete…',
      icon: visuals?.deleteTask,
      destructive: true,
      onClick: () => handlers.onRequestDelete(task),
    }
  );
  return items;
}
