const DASHBOARD_NAV_STORY_PAIRS = [
  [
    'dashboard/organisms/LiquidGlassMenu.stories.tsx',
    'dashboard-organisms-liquidglassmenu--collapsed',
  ],
  [
    'dashboard/organisms/SettingsPaySection.stories.tsx',
    'dashboard-organisms-settingspaysection--active',
  ],
];

const DASHBOARD_NAV_COMPONENTS = [
  'apps/web/components/features/dashboard/organisms/LiquidGlassMenu.tsx',
  'apps/web/components/features/dashboard/organisms/SettingsPaySection.tsx',
];

export function registerDashboardNavStoryRoutes(storyRoutes) {
  for (const [file, id] of DASHBOARD_NAV_STORY_PAIRS) {
    storyRoutes.set(
      `apps/web/components/features/${file}`,
      `/iframe.html?id=${id}&viewMode=story`
    );
  }
  for (const component of DASHBOARD_NAV_COMPONENTS) {
    const storyFile = component.replace(/\.tsx$/, '.stories.tsx');
    const route = storyRoutes.get(storyFile);
    if (route) storyRoutes.set(component, route);
  }
}
