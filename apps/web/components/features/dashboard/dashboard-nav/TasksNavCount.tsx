'use client';

/**
 * Open-task count for the Follow-up Tasks row, from the existing task stats
 * query. Renders nothing while loading, on error or at zero.
 */
export function TasksNavCount({ count }: Readonly<{ count: number }>) {
  if (count <= 0) return null;
  const taskLabel = count === 1 ? 'open task' : 'open tasks';
  return (
    <span
      data-testid='tasks-nav-count'
      className='text-2xs tabular-nums text-tertiary-token'
    >
      {count}
      <span className='sr-only'> {taskLabel}</span>
    </span>
  );
}
