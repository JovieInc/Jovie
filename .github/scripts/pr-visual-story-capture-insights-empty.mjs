/** Story capture routes for insights workspace and shared EmptyState (JOV-16961). */
export function registerInsightsEmptyStoryRoutes(storyRoutes) {
  const insightsWorkspace =
    '/iframe.html?id=dashboard-insights-workspace--empty&viewMode=story';
  for (const file of [
    'apps/web/components/features/dashboard/insights/InsightsPanel.tsx',
    'apps/web/components/features/dashboard/insights/InsightsPanel.stories.tsx',
  ]) {
    storyRoutes.set(file, insightsWorkspace);
  }
  storyRoutes.set(
    'apps/web/components/features/dashboard/insights/InsightsPanel.states.stories.tsx',
    '/iframe.html?id=dashboard-insights-workspace-states--partial-one-group&viewMode=story'
  );

  const emptyState =
    '/iframe.html?id=ui-molecules-emptystate--default&viewMode=story';
  for (const file of [
    'apps/web/components/molecules/EmptyState.tsx',
    'apps/web/components/molecules/EmptyState.stories.tsx',
  ]) {
    storyRoutes.set(file, emptyState);
  }
}
