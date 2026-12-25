// Release planning, rights and publish policy.
export const RELEASES_FILES = [
  // Release policy, revision events, and rights planning return data without markup.
  'apps/web/lib/render-rights/publish-policy.ts',
  'apps/web/lib/release-planning/plan-events.ts',
  'apps/web/lib/release-rights/plan.ts',
  // Autopilot runs and distribution drafts return JSON and stored text; no
  // component imports them.
  'apps/web/app/api/release-autopilot/run/route.ts',
  'apps/web/lib/release-to-revenue/distribution-drafts.ts',
  'apps/web/lib/services/release-autopilot/merch-drop.ts',
];
