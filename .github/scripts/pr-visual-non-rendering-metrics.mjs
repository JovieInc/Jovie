// Metrics, analytics and company-state data.
export const METRICS_FILES = [
  'apps/web/app/api/profile/pac-event/route.ts',
  'apps/web/lib/server-analytics-allowlist.ts',
  'apps/web/lib/server-analytics.ts',
  // Metric definitions, calculations, queries and wire contracts return data.
  // The operator components consuming it have separate routed capture evidence.
  'apps/web/lib/activation/admitted-activation.ts',
  'apps/web/lib/admin/founder-funnel.ts',
  'apps/web/lib/admin/funnel-metrics.ts',
  'apps/web/lib/admin/overview.ts',
  'apps/web/lib/admin/stripe-metrics.ts',
  'apps/web/lib/analytics/business-kpi-sql.ts',
  'apps/web/lib/analytics/business-kpis.ts',
  'apps/web/lib/hud/metrics.ts',
  'apps/web/lib/ovie/company-history/metric-sources.server.ts',
  'apps/web/lib/ovie/shipping-state/client.ts',
  'apps/web/lib/ovie/shipping-state/contract.ts',
  // JOV-16658: approval inbox contract: types, dedupe hash and APNs payloads;
  // no markup. contract.test.ts proves it; inbox UIs capture separately.
  'apps/web/lib/approvals/contract.ts',
  'apps/web/lib/ovie/shipping-state/live.ts',
  'apps/web/lib/ovie/summer-company.server.ts',
  'apps/web/lib/ovie/summer-founder-cohort.server.ts',
  'apps/web/lib/proof-stats/queries.server.ts',
  // JOV-16672: the dashboard approval endpoint returns JSON; profile-approval-queue.test.ts proves decision behavior.
  'apps/web/app/api/dashboard/approvals/[id]/route.ts',
  // JOV-17052: click ingestion returns JSON and writes analytics only.
  'apps/web/app/api/track/route.ts',
  // JOV-17882: first-touch capture posts analytics and returns null; the body
  // helper only ends a denied request. Their unit tests cover both.
  'apps/web/components/features/tracking/AcquisitionCapture.tsx',
  'apps/web/lib/http/discard-response-body.ts',
  // Count-only CRM baseline read by the daily-maintenance cron: SQL and a
  // stderr line only, certified by its guard unit tests (JOV-17531).
  'apps/web/lib/metrics/crm-network.server.ts',
  // Billing funnel → company-state: durable 7d counts only. No markup. The
  // page change is a side-effect call (recordOnboardingCheckoutShown); pixels
  // stay owned by product-screenshots/onboarding-checkout-screen-proof + the
  // checkout Storybook surface.
  'apps/web/app/onboarding/checkout/page.tsx',
  'apps/web/lib/analytics/billing-funnel.server.ts',
  'apps/web/lib/analytics/billing-funnel.ts',
  'apps/web/lib/onboarding/upgrade-offer.ts',
  'apps/web/lib/ovie/company-state-funnel.ts',
  'apps/web/lib/ovie/company-state.server.ts',
  'apps/web/lib/ovie/company-state.ts',
];
