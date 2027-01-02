import { TasksRoute } from './TasksRoute';

export const metadata = { title: 'Tasks' };

export default async function TasksPage() {
  return TasksRoute();
}
