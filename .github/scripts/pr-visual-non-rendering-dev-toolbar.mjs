// The retired local dev toolbar and its dev-only route.
export const DEV_TOOLBAR_FILES = [
  'apps/web/app/api/dev/clear-session/route.ts',
  // The local dev toolbar and its admin toggle are unmounted and deleted. They
  // only ever painted under `next dev`, never in a capture build, and leave no
  // surface behind.
  'apps/web/components/features/admin/OperationalControlPanel.stories.tsx',
  'apps/web/components/features/admin/OperationalControlPanel.tsx',
  'apps/web/components/features/dev/DevToolbar.stories.tsx',
  'apps/web/components/features/dev/DevToolbar.tsx',
  'apps/web/components/features/dev/DevToolbarGate.stories.tsx',
  'apps/web/components/features/dev/DevToolbarGate.tsx',
  'apps/web/components/features/dev/DevToolbarRows.states.stories.tsx',
  'apps/web/components/features/dev/DevToolbarRows.stories.tsx',
  'apps/web/components/features/dev/DevToolbarRows.tsx',
  'apps/web/components/features/dev/FlagBadgeContext.states.stories.tsx',
  'apps/web/components/features/dev/FlagBadgeContext.stories.tsx',
  'apps/web/components/features/dev/FlagBadgeContext.tsx',
];
