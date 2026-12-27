import {
  describeJovieProgress,
  formatTaskDay,
  isTaskClosed,
} from '@/lib/tasks/task-sections';
import type { TaskView } from '@/lib/tasks/types';

interface TaskActivityEntry {
  readonly id: string;
  readonly text: string;
  readonly day: string | null;
}

/** Newest first, from the times the task already stores. Nothing is guessed:
 * a step without its own stored time shows no day. */
export function buildTaskActivity(task: TaskView): TaskActivityEntry[] {
  const entries: TaskActivityEntry[] = [];
  if (isTaskClosed(task)) {
    entries.push({
      id: 'closed',
      text: task.status === 'cancelled' ? 'Cancelled' : 'Marked done',
      day: formatTaskDay(task.completedAt),
    });
  } else if (task.agentStatus !== 'idle') {
    entries.push({
      id: 'jovie',
      text: `Jovie: ${describeJovieProgress(task).toLowerCase()}`,
      day: null,
    });
  }
  if (task.startedAt) {
    entries.push({
      id: 'started',
      text: 'Started',
      day: formatTaskDay(task.startedAt),
    });
  }
  entries.push({
    id: 'added',
    text: 'Added to your tasks',
    day: formatTaskDay(task.createdAt),
  });
  return entries;
}

export function TaskActivity({ task }: Readonly<{ task: TaskView }>) {
  return (
    <section aria-label='Activity' data-testid='task-activity'>
      <h3 className='text-balance pb-2 text-xs text-tertiary-token'>
        Activity
      </h3>
      <ul className='flex flex-col gap-2 text-app text-secondary-token'>
        {buildTaskActivity(task).map(entry => (
          <li key={entry.id} className='flex items-baseline gap-3'>
            <span className='min-w-0 flex-1 truncate'>{entry.text}</span>
            {entry.day ? (
              <span className='shrink-0 text-tertiary-token'>{entry.day}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
