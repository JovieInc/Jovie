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
  // Ovie MCP dispatch: scope authorization, passkey step-up, JSON-RPC
  // envelopes and principal resolution. Server-only; no route renders them,
  // and the mcp unit suites plus the write-step-up guard prove the paths.
  'apps/web/lib/ovie/mcp/authorize.ts',
  'apps/web/lib/ovie/mcp/handler.ts',
  'apps/web/lib/ovie/mcp/principal.ts',
  'apps/web/lib/ovie/mcp/protocol.ts',
  'apps/web/lib/ovie/mcp/step-up.ts',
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
  // JOV-230: the shipping-state route and its poller return a projection and
  // choose an interval; neither paints. OvieShippingStateCard (which has
  // stories) owns the painted pixels, and its suite drives the interval
  // through fake timers.
  'apps/web/app/api/hud/shipping-state/route.ts',
  'apps/web/components/features/admin/hud/useHudShippingStateQuery.ts',
  'apps/web/lib/approvals/__tests__/queue.test-utils.ts',
  // JOV-17591: the one decide path and the item-type registry return JSON
  // and data; the mobile and Ovie inbox views own the pixels.
  'apps/web/lib/approvals/decide.server.ts',
  'apps/web/lib/approvals/item-types.ts',
  'apps/web/lib/approvals/queue-source-close.ts',
  'apps/web/lib/approvals/queue-store.server.ts',
  'apps/web/lib/approvals/queue-types.ts',
  'apps/web/lib/approvals/queue.server.ts',
  'apps/web/lib/approvals/queue.ts',
  'apps/web/lib/db/schema/approval-queue.ts',
  'apps/web/lib/ovie/summer-approval-producer.ts',
  'apps/web/lib/ovie/operator-inbox-preview.ts',
  // JOV-16947: founder-operator Linear upload proxy returns image bytes; the
  // route suite and Operator Inbox stories carry rendered evidence.
  'apps/web/app/api/admin/hud/linear-upload/[...path]/route.ts',
  'apps/web/lib/ovie/linear-upload-proxy.server.ts',
  // Storybook static-build stub under the same URL path (1×1 PNG); not an app surface.
  'apps/web/public/api/admin/hud/linear-upload/asset/c4f0f8d0-pen-draft-chat-pitch-cards.png',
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
  // Fleet supersede: OIDC-authenticated JSON that settles a card and closes its
  // inbox item, proven by summer-card-supersede.test.ts.
  'apps/web/app/api/internal/ovie/summer-cards/[id]/supersede/route.ts',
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
  // JOV-17913: the Summer handoff retry selects rows and the test support
  // builds fixtures. Neither returns markup.
  'apps/web/lib/customer-voice/handoff-retry.ts',
  'apps/web/lib/customer-voice/handoff-retry.test-support.ts',
  // Receipt validation, carry and status projection return data, not markup.
  // Ledger/readback suites prove them; Ovie renderers still require capture.
  // JOV-17789: certification specs, verdict math and its read-only dry run.
  'apps/web/lib/ovie/certifications/certification-spec.ts',
  'apps/web/lib/ovie/certifications/certification-verdict.cli.ts',
  'apps/web/lib/ovie/certifications/certification-verdict.ts',
  'apps/web/lib/ovie/certifications/golden-path-funnel.ts',
  'apps/web/lib/ovie/certifications/golden-path-status.ts',
  'apps/web/lib/ovie/certifications/prod-golden-path-carry.ts',
  'apps/web/lib/ovie/certifications/prod-golden-path-check-runs.ts',
  'apps/web/lib/ovie/certifications/prod-golden-path-ledger.ts',
  'apps/web/lib/ovie/certifications/prod-golden-path-projection.ts',
  // JOV-7202: CAS producer for Summer quality scoreboard; ledger suites prove it.
  'apps/web/lib/ovie/certifications/quality-scoreboard-producer.ts',
];

export const OVIE_HOME_DATA_FILES = [
  // Acquisition predicate and generated preview-env list: data, no paint.
  'apps/web/lib/acquisition/eligibility.ts',
  'apps/web/lib/ovie/generated/preview-env-exceptions.json',
  // Generated performance-budget receipt (performance-factory.mjs); scripts
  // and workflows read it, no app module imports it.
  'apps/web/lib/ovie/generated/performance-invariants-v1.json',
  'apps/web/lib/ovie/home/company-tiles.ts',
  // Ovie Home story-first adapters and the revenue-blocker JSON route return
  // data for OvieHomeCanvas; unit suites prove copy/joins (SSOO-61). Operator
  // admin/hud has no deterministic capture route (unsupported-surface), so the
  // canvas wiring that only threads server-evaluated flags stays non-rendering;
  // StoryFirstCanvas / stories still own painted pixels.
  'apps/web/app/api/ovie/home/blocker/route.ts',
  // HUD page: no deterministic capture route (see above). Removing the dev
  // toolbar dropped its Developer Controls disclosure; the page only threads
  // the dashboard into AdminPage, whose stories own the painted pixels.
  'apps/web/app/hud/page.tsx',
  // Ovie Home ready timing records an analytics sample; it emits no markup.
  'apps/web/lib/ovie/home/home-ready-timing.ts',
  // Linear needs-Tim asks: producer, webhook sync, issue read and the Inbox
  // decision write-back return data; the Ovie and native inboxes own the pixels.
  'apps/web/lib/ovie/founder-approval-deciders.server.ts',
  'apps/web/lib/ovie/founder-approval-producers.server.ts',
  'apps/web/lib/ovie/linear-needs-tim-decision.server.ts',
  'apps/web/lib/ovie/linear-needs-tim.server.ts',
  'apps/web/lib/ovie/linear-needs-tim.ts',
  'apps/web/lib/ovie/mcp/founder-work.ts',
  'apps/web/lib/ovie/needs-tim-labels.mjs',
  // JOV-17600: filing a Summer card pushes it into the founder queue; the
  // filing path, the internal Summer route and founder welcome return data,
  // and the Ovie inbox owns the pixels.
  'apps/web/app/api/internal/ovie/summer-cards/route.ts',
  'apps/web/lib/founder-welcome/server.ts',
  'apps/web/lib/ovie/summer-card-filing.server.ts',
];

export const OVIE_HOME_WIRING_FILES = [
  'apps/web/components/features/admin/hud/OvieHomeCanvas.tsx',
  'apps/web/lib/ovie/home/blocker-work.ts',
  'apps/web/lib/ovie/home/company-blocker.ts',
  'apps/web/lib/ovie/home/home-constraint.ts',
  'apps/web/lib/ovie/home/join-prod-cert.ts',
  'apps/web/lib/ovie/home/story-first.ts',
];
