/** Story capture for unified tasks workspace toolbar (JOV-16949). */
export function registerTasksToolbarStoryRoutes(storyRoutes) {
  const toolbarDefault =
    '/iframe.html?id=features-dashboard-tasks-taskspageworkspacetoolbar--default&viewMode=story';
  for (const file of [
    'apps/web/components/features/dashboard/tasks/TasksPageWorkspaceToolbar.tsx',
    'apps/web/components/features/dashboard/tasks/TasksPageWorkspaceToolbar.stories.tsx',
  ]) {
    storyRoutes.set(file, toolbarDefault);
  }
  storyRoutes.set(
    'apps/web/components/features/dashboard/tasks/TasksPageWorkspaceToolbar.states.stories.tsx',
    '/iframe.html?id=features-dashboard-tasks-taskspageworkspacetoolbar-states--empty-subviews&viewMode=story'
  );
}
