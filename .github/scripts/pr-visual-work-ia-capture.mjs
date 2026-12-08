// Work IA surfaces: files whose pixels render in an existing capture route.
export const DEMO_RELEASES_CAPTURE_FILES = new Set([
  'apps/web/components/features/demo/DemoReleasesExperience.tsx',
  'apps/web/components/features/demo/DemoShowcaseSurface.tsx',
  'apps/web/lib/db/queries/analytics.ts',
  'apps/web/lib/discography/types.ts',
  'apps/web/components/features/demo/DemoReleasesExperience.stories.tsx',
  'apps/web/components/features/demo/mock-release-data.ts',
  'apps/web/components/features/demo/mock-dashboard-data.ts',
  'apps/web/components/features/demo/hero-shell-releases.ts',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow.tsx',
  'apps/web/components/features/release/ActionDial.tsx',
  'apps/web/lib/dial/dial-layout.ts',
  'apps/web/lib/constants/breadcrumb-labels.ts',
]);

// Sidebar and shell chrome visible in the loaded /app/chat shell.
export const WORK_IA_NAV_CAPTURE_FILES = [
  'apps/web/components/features/dashboard/dashboard-nav/DashboardNav.tsx',
  'apps/web/components/features/dashboard/dashboard-nav/shell-nav-helpers.ts',
  'apps/web/lib/app-shell/sidebar-ia.ts',
  'apps/web/lib/app-shell/workspaces.ts',
  'apps/web/components/organisms/UnifiedSidebar.tsx',
  'apps/web/components/features/dashboard/dashboard-nav/config.ts',
  'apps/web/lib/app-shell/HeaderSearchFieldLazy.tsx',
  'apps/web/lib/app-shell/ConnectedTasksNavCount.tsx',
  'apps/web/lib/app-shell/withTasksCount.tsx',
  // JOV-16975: post-nav focus is exercised on the loaded /app/chat shell.
  'apps/web/lib/app-shell/focus-primary-target.ts',
  'apps/web/lib/app-shell/primary-focus-registry.ts',
  'apps/web/lib/app-shell/useAppShellPrimaryFocus.ts',
];

// The signed-in releases table: its banners and the cell renderers that paint
// each row (DSP chip stack, status, artwork) render at /app/library?view=releases.
export const RELEASE_TABLE_CAPTURE_FILES = new Set([
  'apps/web/app/app/(shell)/dashboard/releases/ReleaseCatalogPageClient.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/ReleaseStateBanners.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/ReleaseStateBanners.stories.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/utils/release-table-renderers.tsx',
]);
