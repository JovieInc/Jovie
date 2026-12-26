import { Check, Circle } from 'lucide-react';
import { describeJovieProgress, isTaskClosed } from '@/lib/tasks/task-sections';
import type { TaskView } from '@/lib/tasks/types';

const documentDay = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});

export function formatDocumentDay(value: Date | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? documentDay.format(date) : null;
}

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
      day: formatDocumentDay(task.completedAt),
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
      day: formatDocumentDay(task.startedAt),
    });
  }
  entries.push({
    id: 'added',
    text: 'Added to your tasks',
    day: formatDocumentDay(task.createdAt),
  });
  return entries;
}

function TaskSection({
  heading,
  tasks,
}: Readonly<{ heading: string; tasks: readonly TaskView[] }>) {
  if (!tasks.length) return null;
  return (
    <section aria-label={heading}>
      <h3 className='text-balance pb-1 text-xs text-secondary-token'>
        {heading}
      </h3>
      <ul>
        {tasks.map(item => {
          const done = item.status === 'done';
          const Icon = done ? Check : Circle;
          const date = formatDocumentDay(done ? item.completedAt : item.dueAt);
          return (
            <li key={item.id} className='flex h-10 items-center gap-2 text-app'>
              <Icon
                className='size-3 shrink-0'
                aria-label={done ? 'Done' : 'Open'}
              />
              <span className='truncate'>{item.title}</span>
              {item.description && (
                <span className='hidden min-w-0 truncate text-secondary-token sm:block'>
                  {item.description}
                </span>
              )}
              <span className='ml-auto shrink-0 tabular-nums text-secondary-token'>
                {date ?? (item.status === 'in_progress' ? 'Now' : null)}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function TaskActivity({
  task,
  subtasks = [],
}: Readonly<{ task: TaskView; subtasks?: readonly TaskView[] }>) {
  const deliverables: TaskView[] = [];
  const steps: TaskView[] = [];
  for (const item of subtasks) {
    const category = item.category?.toLowerCase();
    (category === 'deliverable' || category === 'artwork'
      ? deliverables
      : steps
    ).push(item);
  }
  return (
    <div className='order-last flex w-full min-w-0 flex-col gap-6'>
      <TaskSection heading='What to send' tasks={deliverables} />
      <TaskSection heading='Steps' tasks={steps} />
      <section aria-label='Activity' data-testid='task-activity'>
        <h3 className='text-balance pb-1 text-xs text-secondary-token'>
          Activity
        </h3>
        <ul>
          {buildTaskActivity(task).map(entry => (
            <li
              key={entry.id}
              className='flex h-10 items-center gap-2 text-app'
            >
              <span className='min-w-0 flex-1 truncate'>{entry.text}</span>
              {entry.day && (
                <span className='shrink-0 tabular-nums text-secondary-token'>
                  {entry.day}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
