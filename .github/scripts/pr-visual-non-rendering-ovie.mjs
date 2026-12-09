// Ovie server operations and data paths that emit no markup.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const OVIE_DATA_FILES = [
  // Retired flag endpoints return authenticated JSON responses.
  'apps/web/app/api/admin/feature-flags/route.ts',
  'apps/web/app/api/admin/feature-flags/rollback/route.ts',
  // Linear transport authenticates and enqueues events without emitting markup.
  'apps/web/app/api/webhooks/linear/provider-timing.ts',
  'apps/web/app/api/webhooks/linear/route.ts',
  'apps/web/lib/ovie/linear-issue-snapshot.server.ts',
  // Ovie OAuth handles protocol messages and Redis grant state.
  'apps/web/app/api/ovie/oauth/authorize/route.ts',
  'apps/web/app/api/ovie/oauth/revoke/route.ts',
  'apps/web/app/api/ovie/oauth/token/route.ts',
  'apps/web/lib/ovie/mcp/oauth-claims.ts',
  'apps/web/lib/ovie/mcp/oauth-grant-store.ts',
  'apps/web/lib/ovie/mcp/oauth-server.ts',
  // JOV-16860: authenticated approval queue JSON, proven by the route suite.
  'apps/web/app/api/mobile/v1/approvals/route.ts',
  // JOV-16675: native API transport, push registration, and device persistence.
  'apps/ios/Jovie/Core/APIClient.swift',
  'apps/web/app/api/mobile/v1/push-devices/route.ts',
  'apps/web/lib/db/schema/ios-push-devices.ts',
  'apps/web/lib/notifications/ios-push-devices.ts',
  // JOV-16908: exact-revision native decision transport and source write.
  'apps/web/app/api/mobile/v1/approvals/[id]/decision/route.ts',
  'apps/web/lib/mobile/approvals.ts',
  'apps/web/lib/ovie/summer-card-decision-policy.ts',
  'apps/web/lib/ovie/summer-card-digest.ts',
  'apps/web/lib/ovie/summer-cards.server.ts',
  'apps/web/lib/claim/claim-verification.ts',
  'apps/web/lib/claim/claim-verification-review.server.ts',
  // JOV-16598: the durable approval queue, its store, schema, producer and
  // the decision route return data; a minute clock hook has no markup. The
  // Ovie inbox and composer dock capture separately.
  'apps/web/app/api/ovie/summer-cards/[id]/decision/route.ts',
  'apps/web/components/features/admin/hud/useNowMinute.ts',
  'apps/web/lib/approvals/__tests__/queue.test-utils.ts',
  'apps/web/lib/approvals/queue-store.server.ts',
  'apps/web/lib/approvals/queue-types.ts',
  'apps/web/lib/approvals/queue.server.ts',
  'apps/web/lib/approvals/queue.ts',
  'apps/web/lib/db/schema/approval-queue.ts',
  'apps/web/lib/ovie/summer-approval-producer.ts',
  'apps/web/lib/ovie/operator-inbox-preview.ts',
  // JOV-16981: design review inbox JSON, feedback store, and dispatch return
  // data; the workbench story owns painted pixels.
  'apps/web/app/api/ovie/design-review/route.ts',
  'apps/web/lib/ovie/design-review-inbox/catalog.ts',
  'apps/web/lib/ovie/design-review-inbox/contract.ts',
  'apps/web/lib/ovie/design-review-inbox/dispatch-feedback.server.ts',
  'apps/web/lib/ovie/design-review-inbox/feedback-store.server.ts',
  'apps/web/lib/ovie/design-review-inbox/format-feedback.ts',
  'apps/web/lib/ovie/design-review-inbox/validate-feedback.ts',
  // JOV-16727: design candidate ingest, private image route, founder access
  // policy and card contract return data or PNG bytes; no markup. The card
  // they file captures through the DecisionCard design candidate story.
  'apps/web/app/api/ovie/design-candidates/route.ts',
  'apps/web/app/api/ovie/design-candidates/[requestId]/[candidate]/[image]/route.ts',
  'apps/web/lib/api/ovie-founder-access.ts',
  'apps/web/lib/ovie/design-candidates.server.ts',
  'apps/web/lib/ovie/design-candidates.ts',
  // Customer reply approval binds and consumes a server-side decision record.
  'apps/web/app/api/internal/ovie/customer-voice/[id]/reply/route.ts',
  'apps/web/app/api/internal/ovie/summer-cards/[id]/decision/route.ts',
  'apps/web/lib/customer-voice/approval-key.ts',
  'apps/web/lib/customer-voice/capture.server.ts',
  'apps/web/lib/customer-voice/reply.server.ts',
  // JOV-14702: Fleet Room ingestion, Redis readback and Linear GraphQL
  // transport return data. The Fleet Room UI is routed independently.
  'apps/web/lib/ovie/fleet-room.server.ts',
  'apps/web/lib/ovie/linear-coordination-live.ts',
  // Backend paths for machine-only Summer runtime attestations.
  'apps/web/lib/ovie/summer-eve-pin-check.ts',
  'apps/web/lib/ovie/summer-production-identity.ts',
  'apps/web/lib/ovie/summer-production-pin.ts',
  // Customer Voice persists messages and signs the JSON handoff to Summer.
  'apps/web/lib/customer-voice/capture.server.ts',
  'apps/web/lib/customer-voice/signature.ts',
  // JOV-16429: shipping/SLO projection adapters return tile data for
  // OvieHomeCanvas; unit tests prove trust gating. Canvas/stories own pixels.
  'apps/web/lib/ovie/home/flow-home.ts',
  'apps/web/lib/ovie/home/flow-home.test.ts',
  'apps/web/lib/ovie/home/shipping-home.ts',
  'apps/web/lib/ovie/home/slo-measurement-trust.ts',
  'apps/web/lib/ovie/home/stage-label.ts',
  'apps/web/lib/ovie/home/stage-latency-home.ts',
  'apps/web/lib/ovie/home/stage-latency-home.test.ts',
  'apps/web/lib/ovie/shipping-state/stage-summary-types.ts',
];
