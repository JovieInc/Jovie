/** HudShipperPanels backend paths share the partial GitHub limits story. */
export function registerHudShipperStoryRoutes(storyRoutes) {
  const route =
    '/iframe.html?id=features-admin-hud-hudshipperpanels--partial&viewMode=story';
  for (const file of [
    'lib/hud/github-rate-limits.ts',
    'lib/api-client/ledger-bridge.ts',
    'lib/api-client/server.ts',
  ]) {
    storyRoutes.set(`apps/web/${file}`, route);
  }
}
