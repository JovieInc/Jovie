// Vite cannot load the server action implementations in browser stories.
type TaskActions =
  typeof import('@/app/app/(shell)/dashboard/tasks/task-actions');

async function unavailableInStorybook(): Promise<never> {
  throw new Error('Configure a fixture for this dashboard action in Storybook');
}

export const bulkUpdateTasks: TaskActions['bulkUpdateTasks'] =
  unavailableInStorybook;
export const createTask: TaskActions['createTask'] = unavailableInStorybook;
export const deleteTask: TaskActions['deleteTask'] = unavailableInStorybook;
export const getTask: TaskActions['getTask'] = unavailableInStorybook;
export const getTaskBoard: TaskActions['getTaskBoard'] = unavailableInStorybook;
export const getTaskStats: TaskActions['getTaskStats'] = unavailableInStorybook;
export const getTasks: TaskActions['getTasks'] = unavailableInStorybook;
export const moveTask: TaskActions['moveTask'] = unavailableInStorybook;
export const updateTask: TaskActions['updateTask'] = unavailableInStorybook;
