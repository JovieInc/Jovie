// Non-rendering source paths for the PR visual capture router
// (pr-visual-capture-surfaces.mjs). Split out to keep the router under
// the size-500 guard; the router imports this set unchanged.
import { TEST_ACCOUNT_GRANT_FILES } from './pr-visual-non-rendering-grants.mjs';

// Reviewed non-rendering paths from the exact JOV-15384/JOV-8731 failures.
// Keep this explicit: a library neighbor can contain presentation logic.
// These HTTP/SQL/tool operations still require their functional source checks;
// a homepage or an empty chat screenshot cannot certify their behavior.
export const NON_RENDERING_FILES = new Set([
  // iOS eyes-free readback processing and its unit test emit no rendered UI.
  'apps/ios/Jovie/Core/ChatRepository.swift',
  'apps/ios/Jovie/Core/VoiceCaptureContracts.swift',
  'apps/ios/JovieTests/ChatRepositoryTests.swift',
  // JOV-16584: telemetry dispatch has no rendered output.
  'apps/ios/Jovie/Core/Observability/Observability.swift',
  // Metric definitions, calculations, queries and wire contracts return data.
  // The operator components consuming it have separate routed capture evidence.
  'apps/web/lib/activation/admitted-activation.ts',
  'apps/web/lib/admin/conversion-funnel.ts',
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
  'apps/web/lib/ovie/shipping-state/live.ts',
  'apps/web/lib/ovie/summer-company.server.ts',
  'apps/web/lib/ovie/summer-founder-cohort.server.ts',
  'apps/web/lib/proof-stats/queries.server.ts',
  // JOV-16117: agent skill discovery serves JSON and Markdown. The discovery
  // route contract checks the response bytes and digest.
  'apps/web/app/.well-known/agent-skills/[name]/SKILL.md/route.ts',
  'apps/web/app/.well-known/agent-skills/index.json/route.ts',
  'apps/web/lib/agent-ready/discovery.ts',
  // JOV-14353: CLI screenshot intake writes reference artifacts and emits no app markup.
  'apps/web/lib/agent-os/design-reference-corpus/intake/guard.ts',
  'apps/web/lib/agent-os/design-reference-corpus/intake/run.ts',
  'apps/web/lib/agent-os/design-reference-corpus/intake/spend.ts',
  // JOV-12667: response handlers, analytics, and storage fetches emit no markup.
  'apps/web/app/api/connectors/suggested-actions/[id]/approve/route.ts',
  'apps/web/app/api/connectors/suggested-actions/[id]/reject/route.ts',
  'apps/web/app/api/connectors/suggested-actions/[id]/revise/route.ts',
  'apps/web/app/api/dsp/catalog-scan/route.ts',
  'apps/web/app/api/dsp/matches/[id]/confirm/route.ts',
  'apps/web/app/api/link/[id]/route.ts',
  'apps/web/app/api/profile/pac-event/route.ts',
  'apps/web/app/api/promo-downloads/[id]/verify-otp/route.ts',
  'apps/web/app/api/webhooks/sms/route.ts',
  'apps/web/app/api/youtube-thumbnails/preview/route.ts',
  'apps/web/lib/blob-inspection.ts',
  'apps/web/lib/services/album-art/storage.ts',
  'apps/web/app/api/agents/profiles/route.ts',
  // Marketing art upload lint: byte/pixel checks, a vision verdict, a JSON
  // route and a content-record kind. They render no markup; the pages that
  // show a published plate keep their own capture evidence.
  'apps/web/app/api/admin/marketing-media/route.ts',
  'apps/web/lib/content-records/marketing-media.ts',
  'apps/web/lib/content-records/registry.ts',
  'apps/web/lib/media/marketing-asset/banned-assets.json',
  'apps/web/lib/media/marketing-asset/banned.ts',
  'apps/web/lib/media/marketing-asset/deterministic.ts',
  'apps/web/lib/media/marketing-asset/index.ts',
  'apps/web/lib/media/marketing-asset/lint.ts',
  'apps/web/lib/media/marketing-asset/policy.ts',
  'apps/web/lib/media/marketing-asset/vision-judge.ts',
  // Authenticated runtime database attestation and startup checks return no markup.
  'apps/web/app/api/health/db/route.ts',
  'apps/web/lib/startup/db-host-guard.ts',
  'apps/web/lib/startup/database-isolation-proof.ts',
  'apps/web/app/api/chat/confirm-edit/route.ts',
  // Welcome chat returns the owned thread as JSON. Its route and onboarding
  // journey check the return, while the chat components remain capture inputs.
  'apps/web/app/api/onboarding/welcome-chat/route.ts',
  // Cron validates promotion evidence and writes aggregation results.
  'apps/web/lib/onboarding/promotion-gate.ts',
  'apps/web/lib/onboarding/script-aggregation.ts',
  // JOV-13165: the MCP OAuth issuer signs and verifies credentials without rendering markup.
  'apps/web/lib/ovie/mcp/oauth.ts',
  // OAuth start handlers: 302 to the provider or back with ?error=; no markup.
  // scripts/connector-outcome-probe.ts proves them against production.
  'apps/web/app/api/connectors/google/authorize/route.ts',
  'apps/web/app/api/connectors/spotify/authorize/route.ts',
  'apps/web/app/api/connectors/youtube/authorize/route.ts',
  // Settings Connections loaders/availability/token vault/types: server-only
  // data. ConnectorsClient + ConnectorCard capture the painted surface.
  'apps/web/app/app/(shell)/settings/connectors/connectors-data.ts',
  'apps/web/lib/connectors/availability.server.ts',
  'apps/web/lib/connectors/token-vault.ts',
  'apps/web/lib/utils/pii-encryption.ts',
  'apps/web/lib/connectors/types.ts',
  // Stripe webhook and billing reconciliation server code; no UI (JOV-14727).
  'apps/web/app/api/cron/billing-reconciliation/route.ts',
  // Daily billing receipts and payment follow-through affect the ledger.
  'apps/web/app/api/cron/daily-maintenance/route.ts',
  'apps/web/lib/billing/subscription-conversion.server.ts',
  'apps/web/lib/billing/trial-analytics.server.ts',
  'apps/web/lib/stripe/webhooks/post-activation.ts',
  'apps/web/app/api/cron/cleanup-idempotency-keys/route.ts',
  'apps/web/app/api/cron/process-workflow-runs/route.ts',
  'apps/web/app/api/dashboard/first-ready/route.ts',
  'apps/web/app/api/stripe/webhooks/route.ts',
  // Checkout creation and subscription cancellation return JSON; exact-origin
  // selection validates URLs. Their route and origin suites prove behavior,
  // with no rendered markup.
  'apps/web/app/api/stripe/cancel/route.ts',
  'apps/web/app/api/stripe/checkout/route.ts',
  'apps/web/lib/stripe/checkout-return-origin.ts',
  // Golden-path receipt ingest: JSON in, JSON out; the route suite proves it.
  'apps/web/app/api/internal/ovie/golden-path-evidence/route.ts',
  'apps/web/app/api/music/mcp/route.ts',
  'apps/web/app/api/teleprompter/takes/[takeId]/route.ts',
  'apps/web/app/api/teleprompter/takes/upload-token/route.ts',
  'apps/web/app/api/v1/actions/[actionId]/invoke/route.ts',
  'apps/web/app/api/v1/actions/route.ts',
  'apps/web/app/app/(shell)/dashboard/releases/catalog-task-actions.ts',
  'apps/web/app/app/(shell)/dashboard/releases/task-actions.ts',
  'apps/web/app/app/(shell)/dashboard/tasks/recording-actions.ts',
  'apps/web/app/app/(shell)/dashboard/tasks/saved-release-plan-actions.ts',
  'apps/web/app/app/(shell)/dashboard/tasks/task-actions.ts',
  'apps/web/lib/a11y/modal-focus-boundary.ts', // focus trap: no paint
  'apps/web/lib/actions/execution-ledger.server.ts',
  'apps/web/lib/actions/fleet/dispatcher.ts',
  'apps/web/lib/actions/fleet/worker-identity.ts',
  'apps/web/lib/actions/owner/dispatcher.ts',
  'apps/web/lib/actions/owner/http.ts',
  'apps/web/lib/actions/owner/model.ts',
  'apps/web/lib/actions/owner/retention.ts',
  'apps/web/lib/actions/owner/tasks.ts',
  'apps/web/lib/actions/task-agents/authority.server.ts',
  'apps/web/lib/actions/task-agents/discovery.ts',
  'apps/web/lib/actions/task-agents/http.ts',
  'apps/web/lib/actions/task-agents/operations.server.ts',
  // Public discovery documents return text/plain or negotiated Markdown.
  // Their route suites verify the links, format, and guidance.
  'apps/web/app/llms-full.txt/route.ts',
  'apps/web/app/llms.txt/route.ts',
  'apps/web/lib/agent/homepage-markdown.ts',
  'apps/web/lib/agent/site-llms-guidance.ts',
  // Model routing data and the Workers AI provider map: server-side model
  // choice, no route renders them (unit tests in tests/unit/lib/ai prove them).
  'apps/web/lib/ai/routing.json',
  'apps/web/lib/ai/workers-ai.ts',
  'apps/web/lib/ai/tools/bio-text.ts',
  'apps/web/lib/ai/tools/extract-bio-candidate.ts',
  'apps/web/lib/ai/tools/import-bio-from-url.ts',
  'apps/web/lib/api/public-agent-openapi.ts',
  'apps/web/lib/api/smart-link-openapi.ts',
  'apps/web/lib/api/v1/openapi-types.ts',
  'apps/web/lib/api/v1/openapi.ts',
  'apps/web/lib/auth/agent-api-key.ts',
  'apps/web/lib/auth/api-key-plugin.ts',
  'apps/web/lib/auth/better-auth.ts',
  'apps/web/lib/auth/profile-access.ts',
  'apps/web/lib/auth/rate-limit-rules.ts',
  // Post-auth navigation bookkeeping (window.location); no markup. Its
  // callers in components/features/auth/ are captured on /signin.
  'apps/web/lib/auth/same-document-redirect.ts',
  // ONB-74/76: chat→AuthShell CTA bridge (subscribe/dispatch only). Compact
  // AuthShell + EmailCodeAuthForm callers are captured on /signin and /start.
  'apps/web/lib/auth/onboarding-auth-cta-bridge.ts',
  'apps/web/lib/auth/auth-shell-callbacks.ts',
  'apps/web/components/features/auth/useCompactOnboardingAuthNavCta.ts',
  'apps/web/components/features/auth/useCompactOnboardingAuthOauthCta.ts',
  // ONB-78: chat→optional Instagram/TikTok enrichment bridge + hook. No
  // markup; PostKeepEnrichmentChips / OnboardingChat callers paint on /start.
  'apps/web/lib/onboarding/onboarding-enrichment-cta-bridge.ts',
  'apps/web/components/features/onboarding/usePostKeepEnrichmentCtaBridge.ts',
  'apps/web/lib/billing/webhook-replay.ts',
  // Billing status JSON + Redis stale cache; TasksRoute/tasks-gate callers
  // capture the painted mount/upgrade surface on /app/tasks.
  'apps/web/app/api/billing/status/route.ts',
  'apps/web/lib/billing/status-cache.ts',
  'apps/web/lib/chat/request-validation.ts',
  // Server turn execution and model constants; the assistant-bar A/B
  // eval proves reply quality, a chat screenshot cannot.
  'apps/web/lib/chat/run.ts',
  // Which attachment parts a model receives (server-only model input);
  // attachment-policy.test.ts and run.attachments.test.ts prove it.
  'apps/web/lib/chat/attachment-policy.ts',
  'apps/web/lib/constants/ai-models.ts',
  'apps/web/lib/chat/system-prompt.ts',
  'apps/web/lib/chat/tool-schemas.ts',
  'apps/web/lib/chat/tools/tasks.ts',
  'apps/web/lib/chat/types.ts',
  // Test-account lease service, its cron-bearer routes and the scheduled
  // cleanup job: HTTP and SQL only, certified by their PGlite proof tests.
  'apps/web/app/api/cron/cleanup-dogfood-accounts/route.ts',
  'apps/web/app/api/cron/frequent/route.ts',
  'apps/web/app/api/internal/test-accounts/release/route.ts',
  'apps/web/app/api/internal/test-accounts/route.ts',
  'apps/web/lib/accounts/dogfood-tmp-cleanup.ts',
  'apps/web/lib/accounts/test-account-cleanup-run.server.ts',
  'apps/web/lib/accounts/test-account-lease-access.ts',
  'apps/web/lib/accounts/test-account-lease-client.ts',
  'apps/web/lib/accounts/test-account-lease.ts',
  'apps/web/lib/cron/outreach-batch-size.ts',
  // Acquisition predicate and generated preview-env list: data, no paint.
  'apps/web/lib/acquisition/eligibility.ts',
  'apps/web/lib/ovie/generated/preview-env-exceptions.json',
  // Receipt validation, carry and status projection return data, not markup.
  // Ledger/readback suites prove them; Ovie renderers still require capture.
  'apps/web/lib/ovie/certifications/golden-path-funnel.ts',
  'apps/web/lib/ovie/certifications/golden-path-status.ts',
  'apps/web/lib/ovie/certifications/prod-golden-path-carry.ts',
  'apps/web/lib/ovie/certifications/prod-golden-path-ledger.ts',
  'apps/web/lib/ovie/certifications/prod-golden-path-projection.ts',
  // JOV-7202: CAS producer for Summer quality scoreboard; ledger suites prove it.
  'apps/web/lib/ovie/certifications/quality-scoreboard-producer.ts',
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
  // Local-dev session reset: a JSON route that clears cookies, no markup.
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
  'apps/web/components/features/admin/hud/OvieHomeCanvas.tsx',
  'apps/web/lib/ovie/home/blocker-work.ts',
  'apps/web/lib/ovie/home/company-blocker.ts',
  'apps/web/lib/ovie/home/home-constraint.ts',
  'apps/web/lib/ovie/home/join-prod-cert.ts',
  'apps/web/lib/ovie/home/story-first.ts',
  // Speaker choice, Eve admission, and the chat HTTP handler return events,
  // not markup. Speaker/admission suites prove the hop (JOV-14997, JOV-14998).
  'apps/web/app/api/chat/route.ts',
  'apps/web/lib/ovie/summer-eve-speaker.ts',
  'apps/web/lib/ovie/summer-failure.ts',
  'apps/web/lib/ovie/summer-forbidden-fallbacks.ts',
  'apps/web/lib/ovie/summer-fast-speaker.ts',
  'apps/web/lib/ovie/summer-stream.ts',
  'apps/web/lib/ovie/summer-transport.ts',
  'apps/web/lib/ovie/summer-turn-admission.ts',
  'apps/web/lib/db/schema/test-account-leases.ts',
  ...TEST_ACCOUNT_GRANT_FILES,
  // Lead intake and batch qualification parse and score data on the server.
  'apps/web/lib/leads/buyer-signals.ts',
  'apps/web/lib/leads/public-link-observation.ts',
  'apps/web/lib/leads/public-link-page-parsers.ts',
  'apps/web/lib/privacy/data-classes.ts',
  'apps/web/lib/db/client/connection.ts',
  'apps/web/lib/db/client/schema-db.ts',
  'apps/web/lib/db/client/types.ts',
  'apps/web/lib/db/creator-documents/task-recording.ts',
  'apps/web/lib/db/fleet-task-scope.ts',
  'apps/web/lib/db/schema/action-executions.ts',
  'apps/web/lib/db/schema/api-keys.ts',
  'apps/web/lib/db/schema/enums.ts',
  'apps/web/lib/db/schema/index.ts',
  'apps/web/lib/db/schema/profile-creation-attributions.ts',
  'apps/web/lib/db/schema/tasks.ts',
  // Read-only daily dogfood probe; its route suite and unit tests prove it.
  'apps/web/lib/dogfood/account-truth.ts',
  'apps/web/lib/dogfood/presence-truth.ts',
  // Email-signature icon key list and URL builder; the PNGs it names are
  // checked by tests/unit/lib/email-signature/social-icons.test.ts.
  'apps/web/lib/email-signature/social-icons.ts',
  // Canonical-surface, design-taste and screenshot registries: data read by
  // the catalog check and scripts; no route renders them (signed-in audit
  // TRU-01). check-screenshot-catalog.ts and their unit tests prove them.
  'apps/web/lib/agent-os/design-taste-jury/benchmarks.ts',
  'apps/web/lib/canonical-surfaces.ts',
  // Model id constants for the screenshot defect review; renders nothing.
  'apps/web/lib/agent-os/visual-defects/review-image.ts',
  // Muse listing readiness + trust-surface-visual receipt emitter: JSON
  // adapters over route-DOM artifacts; no route renders them. Unit suites
  // and emit-trust-surface-visual CLI dry-run prove them (MAR-9).
  'apps/web/lib/agent-distribution/readiness.ts',
  'apps/web/lib/agent-distribution/trust-surface-visual.ts',
  // Provider catalog import and release SQL writes (JOV-14403).
  'apps/web/lib/discography/apple-music-catalog.ts',
  'apps/web/lib/discography/apple-music-import.ts',
  'apps/web/lib/discography/queries.ts',
  'apps/web/lib/domain/write-registry.json',
  'apps/web/lib/entitlements/server.ts',
  // Server-side flag decisions: they return values and render nothing.
  'apps/web/lib/flags/registry.ts',
  'apps/web/lib/flags/server.ts',
  'apps/web/lib/ingestion/flows/profile-creation.ts',
  'apps/web/lib/ingestion/flows/social-platform-flow.ts',
  'apps/web/lib/ingestion/flows/social-platform-ingest.ts',
  // Repository guidance; no rendered route or application import consumes it.
  'apps/web/lib/queries/README.md',
  'apps/web/lib/rate-limit/agent-profile-config.ts',
  'apps/web/lib/rate-limit/agent-profile-limiters.ts',
  'apps/web/lib/rate-limit/ai-egress.ts',
  'apps/web/lib/rate-limit/config.ts',
  'apps/web/lib/rate-limit/index.ts',
  'apps/web/lib/rate-limit/limiters.ts',
  'apps/web/lib/rate-limit/outage-policy.ts',
  'apps/web/lib/rate-limit/utils.ts', // HTTP response headers and quota helpers
  // SEO certify debt baseline: read only by the seo-certify script and its
  // sweep test, which prove it; no route renders it.
  'apps/web/lib/seo/seo-certify-baseline.json',
  // Server env schema: validation only, renders nothing.
  'apps/web/lib/env-server-schema.ts',
  'apps/web/lib/screenshots/registry.ts',
  'apps/web/lib/stripe/customer-sync.ts',
  'apps/web/lib/stripe/customer-sync/billing-info.ts',
  'apps/web/lib/stripe/customer-sync/index.ts',
  'apps/web/lib/stripe/customer-sync/queries.ts',
  'apps/web/lib/stripe/customer-sync/types.ts',
  'apps/web/lib/stripe/customer-sync/update-status.ts',
  'apps/web/lib/stripe/webhooks/base-handler.ts',
  'apps/web/lib/stripe/webhooks/handlers/payment-handler.ts',
  'apps/web/lib/stripe/webhooks/handlers/subscription-handler.ts',
  'apps/web/lib/stripe/webhooks/reconciliation.ts',
  'apps/web/lib/stripe/webhooks/utils.ts',
  // Synthetic fixture plans, SQL reconciliation and DB-host validation only.
  // PGlite/guard suites and the exact-deployment semantic canary prove them.
  'apps/web/lib/synthetic/crawl-content-fixture.server.ts',
  'apps/web/lib/synthetic/crawl-content-fixture.ts',
  'apps/web/lib/synthetic/staging-release-fixture.ts',
  'apps/web/lib/tasks/agent-assignment-contract.ts',
  'apps/web/lib/tasks/agent-assignment-workflow.server.ts',
  'apps/web/lib/tasks/agent-assignment.server.ts',
  'apps/web/lib/tasks/agent-connection-state.server.ts',
  'apps/web/lib/tasks/agent-connections.server.ts',
  'apps/web/lib/tasks/agent-execution-state.server.ts',
  'apps/web/lib/tasks/agent-execution.server.ts',
  'apps/web/lib/tasks/agent-mutation-guard.server.ts',
  'apps/web/lib/tasks/agent-results.server.ts',
  'apps/web/lib/tasks/agent-retirement.server.ts',
  'apps/web/lib/tasks/dedupe-release-tasks.ts',
  'apps/web/lib/tasks/errors.ts',
  'apps/web/lib/tasks/mutation-validation.server.ts',
  'apps/web/lib/tasks/mutations.server.ts',
  'apps/web/lib/tasks/playbooks/instantiate.ts',
  'apps/web/lib/tasks/playbooks/materialize-release-plan.server.ts',
  'apps/web/lib/tasks/playbooks/saved-release-plan.server.ts',
  'apps/web/lib/tasks/playbooks/saved-release-plan.ts',
  'apps/web/lib/tasks/playbooks/types.ts',
  'apps/web/lib/tasks/readers.server.ts',
  'apps/web/lib/tasks/recording-attention-contract.ts',
  'apps/web/lib/tasks/recording-attention-queue.ts',
  'apps/web/lib/tasks/recording-attention-recipient.server.ts',
  'apps/web/lib/tasks/recording-attention.server.ts',
  'apps/web/lib/tasks/recording-intent.server.ts',
  'apps/web/lib/tasks/recording-lease.ts',
  'apps/web/lib/tasks/recording-state.server.ts',
  'apps/web/lib/tasks/recording-takes.server.ts',
  'apps/web/lib/tasks/recording-workflow.server.ts',
  'apps/web/lib/tasks/task-move-helpers.server.ts',
  'apps/web/lib/tasks/task-update.ts',
  'apps/web/lib/tasks/task-view.ts',
  'apps/web/lib/tasks/types.ts',
  'apps/web/lib/teleprompter/takes/route-error.ts',
  'apps/web/lib/teleprompter/takes/server.ts',
  // Address normalization and send-block predicates; no component, copy or
  // formatting for display (JOV-13012).
  'apps/web/lib/utils/email.ts',
  // Book discovery: catalog fetchers, pure parsers, author matching, ISBN math
  // and store URL building. No caller renders it yet; the book smart link page
  // that does is its own surface.
  'apps/web/lib/book-discovery/__fixtures__/quiet-advantage.ts',
  'apps/web/lib/book-discovery/author-match.ts',
  'apps/web/lib/book-discovery/discover.ts',
  'apps/web/lib/book-discovery/isbn.ts',
  'apps/web/lib/book-discovery/sources.ts',
  'apps/web/lib/book-discovery/store-links.ts',
  'apps/web/lib/book-discovery/types.ts',
  // Work Files panel attach-elsewhere helpers: pure functions moved out of
  // LibraryFilesPanel.tsx, which renders their result and carries the capture.
  'apps/web/components/features/library/library-attach-elsewhere.ts',
  // Add Version rules and its browser upload (hash, length, blob, POST): the
  // LibraryAddVersion row renders their result and carries the Work capture.
  'apps/web/components/features/library/library-add-version-upload.ts',
  'apps/web/components/features/library/library-add-version.ts',
  // Merch phrase choice: wearability scoring, catalog source candidates and the
  // chat tool that picks one. No component; the shirt mockups are attached to
  // the PR as evidence instead.
  'apps/web/lib/chat/tools/merch-tools.ts',
  'apps/web/lib/merch/phrase-wearability.ts',
  'apps/web/lib/merch/source-candidates.ts',
  // Release emails to fans: cron scheduling and sending, the monthly cap and
  // its counter table, the test sink, and server-event and privacy registries.
  // Only the crons and the email template consume them; no page renders them.
  'apps/web/app/api/cron/schedule-release-notifications/route.ts',
  'apps/web/app/api/cron/send-release-notifications/route.ts',
  'apps/web/lib/db/schema/sender.ts',
  'apps/web/lib/notifications/providers/recording-sink.ts',
  'apps/web/lib/notifications/quota.ts',
  'apps/web/lib/notifications/release-eligibility.ts',
  'apps/web/lib/notifications/release-email-cap.ts',
  'apps/web/lib/notifications/release-events.ts',
  'apps/web/lib/notifications/service.ts',
  'apps/web/lib/server-analytics-allowlist.ts',
  'apps/web/lib/server-analytics.ts',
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
  // Signup keeps going when Spotify search fails (degrade, not die). The /start
  // onboarding chat has no capture route yet. engine, the skip turn and the
  // search route are server logic; widget-events and the artifact helper carry
  // two copy strings, pinned by the OnboardingSpotifyArtistPickerCard and
  // OnboardingToolArtifacts unit tests.
  'apps/web/app/api/spotify/search/route.ts',
  'apps/web/components/features/onboarding/onboardingToolArtifactHelpers.ts',
  'apps/web/lib/chat/onboarding-script/engine.ts',
  'apps/web/lib/chat/onboarding-script/spotify-skip-turn.ts',
  'apps/web/lib/chat/onboarding-script/widget-events.ts',
  // ONB-74/76: auth-step free-text CTA parser (email / oauth / send / sign-in /
  // trouble). No markup; OnboardingChat + AuthShell unit tests pin behaviour.
  'apps/web/lib/chat/onboarding-script/auth-cta-intent.ts',
  // ONB-78: auth-step Instagram/TikTok expand free-text parser. No markup;
  // enrichment bridge + ChatProposeNextStepCard unit tests pin behaviour.
  'apps/web/lib/chat/onboarding-script/enrichment-cta-intent.ts',
  // The Resend send call (server-only): a send budget, no markup. The transport
  // timeout and gateway wiring unit tests prove it.
  'apps/web/lib/email/gateway/resend-transport.ts',
  // Work version stacks (JOV-9226): the Drizzle table definitions. Nothing
  // renders them until the Files tab reads versions in a later change.
  'apps/web/lib/db/schema/library-version-stacks.ts',
  // Its owned JSON API and the server store behind it: JSON in, JSON out;
  // the route and store suites prove them.
  'apps/web/app/api/library/versions/route.ts',
  'apps/web/lib/library/version-stacks-contract.ts',
  'apps/web/lib/library/version-stacks-store.server.ts',
  'apps/web/lib/library/version-stacks.server.ts',
  'apps/web/lib/library/version-stacks.ts',
  // YouTube sync classifies intake metadata before storage and release linking.
  // The classifier and sync unit suites prove this server-side behavior.
  'apps/web/lib/youtube-library/classify.ts',
  // Public Jovie Link create/read/reuse (JOV-7663, JOV-16517): JSON create
  // route, Drizzle table, and store/principal/resolve helpers. The /l/[code]
  // and claim pages own paint; their route suites + create-read-reuse proof
  // certify behavior.
  'apps/web/app/api/links/route.ts',
  'apps/web/lib/db/schema/smart-links.ts',
  'apps/web/lib/smart-link-mvp/contract.ts',
  'apps/web/lib/smart-link-mvp/page-metadata.ts',
  'apps/web/lib/smart-link-mvp/principal.ts',
  'apps/web/lib/smart-link-mvp/resolve.ts',
  'apps/web/lib/smart-link-mvp/store.ts',
  // Shared works (JOV-16690): Drizzle tables, the pure access policy and the
  // server-side identity/grant store. Nothing renders them until the releases
  // table reads shared works (JOV-16691); the lib/works PGlite evals prove them.
  'apps/web/lib/db/schema/work-access.ts',
  'apps/web/lib/works/collaboration-policy.ts',
  'apps/web/lib/works/shared-works.server.ts',
  'apps/web/lib/works/work-identity.server.ts',
  // Spotify outage resilience: the sign-up import retry and the claim reach
  // hold. Queue jobs, the drain cron and server actions whose only UI-facing
  // change is the message returned in the existing verification-pending state.
  'apps/web/app/api/cron/process-ingestion-jobs/route.ts',
  'apps/web/app/app/(shell)/dashboard/releases/actions.ts',
  'apps/web/app/onboarding/actions/connect-spotify.ts',
  'apps/web/lib/claim/claim-verification.server.ts',
  // Pure claim/payment/proof records; their transition tests prove behavior.
  'apps/web/lib/claim/claim-verification.ts',
  'apps/web/lib/claim/reach-hold.ts',
  'apps/web/lib/claim/reach-recheck-queue.server.ts',
  'apps/web/lib/claim/reach-recheck.server.ts',
  'apps/web/lib/ingestion/jobs/open-retry-job.ts',
  'apps/web/lib/ingestion/jobs/spotify-import-retry.ts',
  'apps/web/lib/ingestion/processor.ts',
  'apps/web/lib/ingestion/scheduler.ts',
  'apps/web/lib/onboarding/spotify-import-retry.ts',
]);
