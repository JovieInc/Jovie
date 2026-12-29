import { OPEN_TASK_STATUS } from '@/lib/tasks/task-board';
import type { TaskView } from '@/lib/tasks/types';

/** Home previews three rows. The stats query counts the same work without a cap. */
export const WAITING_TASKS = {
  status: OPEN_TASK_STATUS,
  assigneeKind: 'human',
  limit: 3,
} as const;

export function isWaitingTask(task: Pick<TaskView, 'status' | 'assigneeKind'>) {
  return (
    task.status === WAITING_TASKS.status &&
    task.assigneeKind === WAITING_TASKS.assigneeKind
  );
}
