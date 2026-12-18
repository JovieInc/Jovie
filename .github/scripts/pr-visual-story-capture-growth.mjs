export function registerGrowthStoryRoutes(storyRoutes) {
  // The company Growth Board uses an operator-only route. Render its populated
  // read-only state at both capture viewports using the same table component.
  const growthBoardRoute =
    '/iframe.html?id=admin-growth-board--desktop&viewMode=story';
  for (const file of [
    'apps/web/app/app/(shell)/admin/growth/page.tsx',
    'apps/web/components/features/admin/growth-board/GrowthBoard.tsx',
    'apps/web/components/features/admin/growth-board/GrowthBoard.stories.tsx',
    'apps/web/lib/growth/company-board.server.ts',
  ]) {
    storyRoutes.set(file, growthBoardRoute);
  }

  // The Growth acquisition view reads operator data. Capture its leaderboard
  // with a populated cohort fixture at the same phone and desktop viewports.
  const offerLeaderboardRoute =
    '/iframe.html?id=admin-growth-offer-leaderboard--populated&viewMode=story';
  for (const file of [
    'apps/web/app/app/(shell)/admin/growth/OfferLeaderboard.tsx',
    'apps/web/components/features/admin/leads/OfferLeaderboard.stories.tsx',
  ]) {
    storyRoutes.set(file, offerLeaderboardRoute);
  }
}
