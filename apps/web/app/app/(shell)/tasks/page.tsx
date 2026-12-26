import { TasksRoute } from './TasksRoute';

export default async function TasksPage({
  searchParams,
}: {
  readonly searchParams?: Promise<{ task?: string | string[] }>;
} = {}) {
  const task = (await searchParams)?.task;
  return TasksRoute(typeof task === 'string' && task ? task : undefined);
}
