'use client';

/**
 * Waiting items for the sidebar, from the shared inbox or task stats
 * query. Renders nothing while loading, on error or at zero.
 */
export function TasksNavCount({ count }: Readonly<{ count: number }>) {
  if (count <= 0) return null;
  const taskLabel = count === 1 ? 'item waiting' : 'items waiting';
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
