export function registerAudienceStoryRoutes(storyRoutes) {
  // The Audience overview reads named people and growth counts. Its data,
  // helpers and made-up fixtures render the populated overview story at both
  // capture viewports (JOV-17989).
  const audienceOverviewRoute =
    '/iframe.html?id=features-dashboard-audience-audienceoverview--twenty-people&viewMode=story';
  for (const file of [
    'apps/web/app/app/(shell)/dashboard/audience/audience-overview-data.ts',
    'apps/web/components/features/dashboard/audience/AudienceOverview.fixtures.ts',
    'apps/web/lib/audience/overview.ts',
  ]) {
    storyRoutes.set(file, audienceOverviewRoute);
  }
}
