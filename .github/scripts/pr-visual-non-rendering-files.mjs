// Non-rendering source paths for the PR visual capture router
import { ACCOUNT_EMAIL_DATA_FILES } from './pr-visual-non-rendering-account-email.mjs';
import { AI_BACKEND_FILES } from './pr-visual-non-rendering-ai.mjs';
import { AUDIENCE_DATA_FILES } from './pr-visual-non-rendering-audience.mjs';
import { AUTH_DATA_FILES } from './pr-visual-non-rendering-auth.mjs';
import { CONNECTOR_BILLING_FILES } from './pr-visual-non-rendering-billing.mjs';
import { COMMAND_PALETTE_DATA_FILES } from './pr-visual-non-rendering-commands.mjs';
import { CONTACT_ACCESS_FILES } from './pr-visual-non-rendering-contact-access.mjs';
import { CREATOR_DOCUMENT_FILES } from './pr-visual-non-rendering-creator-documents.mjs';
import { CRM_PEOPLE_DATA_FILES } from './pr-visual-non-rendering-crm-people.mjs';
import { DISCOGRAPHY_DATA_FILES } from './pr-visual-non-rendering-discography.mjs';
import { ROUTE_ERROR_RECOVERY_FILES } from './pr-visual-non-rendering-error-recovery.mjs';
import { FLAG_RETIREMENT_FILES } from './pr-visual-non-rendering-flag-retirement.mjs';
import { FLEET_LEDGER_FILES } from './pr-visual-non-rendering-fleet-ledger.mjs';
import { TEST_ACCOUNT_GRANT_FILES } from './pr-visual-non-rendering-grants.mjs';
import { INGESTION_FLOW_FILES } from './pr-visual-non-rendering-ingestion.mjs';
import { MARKETING_ASSEMBLER_FILES } from './pr-visual-non-rendering-marketing-assembler.mjs';
import { PUBLIC_METADATA_CACHE_FILES } from './pr-visual-non-rendering-metadata-cache.mjs';
import { MOBILE_PHOTO_BACKEND_FILES } from './pr-visual-non-rendering-mobile-photos.mjs';
import {
  OVIE_DATA_FILES,
  OVIE_HOME_DATA_FILES,
  OVIE_HOME_WIRING_FILES,
} from './pr-visual-non-rendering-ovie.mjs';
import { PIPELINE_BACKEND_FILES } from './pr-visual-non-rendering-pipeline.mjs';
import { PRIVACY_DATA_FILES } from './pr-visual-non-rendering-privacy.mjs';
import { PER_ACCOUNT_RATE_LIMIT_FILES } from './pr-visual-non-rendering-rate-limit.mjs';
import { REASONING_JOB_FILES } from './pr-visual-non-rendering-reasoning-jobs.mjs';
import { SECURITY_REQUEST_INTEGRITY_FILES } from './pr-visual-non-rendering-security.mjs';
import { SENTRY_BACKEND_FILES } from './pr-visual-non-rendering-sentry.mjs';
import { SMART_LINK_FILES } from './pr-visual-non-rendering-smart-links.mjs';
import { WAITLIST_ADMISSION_FILES } from './pr-visual-non-rendering-waitlist.mjs';
import { EXTENSION_BACKEND_FILES } from './pr-visual-non-rendering-web-extension.mjs';

// Reviewed non-rendering paths from the JOV-15384/JOV-8731 failures. Keep this explicit: a
// library neighbor can contain presentation logic; each path still needs its functional check.
export const NON_RENDERING_FILES = new Set([
  ...ACCOUNT_EMAIL_DATA_FILES,
  ...AI_BACKEND_FILES,
  ...AUDIENCE_DATA_FILES,
  ...SENTRY_BACKEND_FILES,
  ...WAITLIST_ADMISSION_FILES,
  ...AUTH_DATA_FILES,
  ...SECURITY_REQUEST_INTEGRITY_FILES,
  ...COMMAND_PALETTE_DATA_FILES,
  ...CONTACT_ACCESS_FILES,
  ...CRM_PEOPLE_DATA_FILES,
  ...DISCOGRAPHY_DATA_FILES,
  ...MOBILE_PHOTO_BACKEND_FILES,
  ...PER_ACCOUNT_RATE_LIMIT_FILES,
  ...ROUTE_ERROR_RECOVERY_FILES,
  ...FLAG_RETIREMENT_FILES,
  ...FLEET_LEDGER_FILES,
  ...CREATOR_DOCUMENT_FILES,
  // JOV-16900: image URL versioning returns a string and renders nothing; unit suites cover it.
  'apps/web/lib/images/versioning.ts',
  // TIM-277: Cache-Control policy returns header objects for next.config and
  // renders nothing; next-config-cache-headers.test.ts covers every value.
  'apps/web/lib/routing/cache-header-policy.js',
  ...MARKETING_ASSEMBLER_FILES,
  // JOV-17675: retargeting ad creatives render to PNG/SVG files for ad platforms,
  // never into an app screen. render.test.ts certifies all four sizes by pixel
  // (lint, safe zones, nothing drawn over the subject); the PR carries renders.
  'apps/web/lib/retargeting/claim-creatives.ts',
  'apps/web/lib/retargeting/layouts.ts',
  'apps/web/lib/retargeting/package/__fixtures__/heroes.ts',
  'apps/web/lib/retargeting/package/__snapshots__/render.test.ts.snap',
  'apps/web/lib/retargeting/package/creative.tsx',
  'apps/web/lib/retargeting/package/geometry.ts',
  'apps/web/lib/retargeting/package/index.ts',
  'apps/web/lib/retargeting/package/plan.ts',
  'apps/web/lib/retargeting/package/render.tsx',
  // JOV-16822: revision operations only manipulate typed board data.
  'apps/web/lib/artboards/homepage-hero.ts',
  // Release policy, revision events, and rights planning return data without markup.
  'apps/web/lib/render-rights/publish-policy.ts',
  'apps/web/lib/release-planning/plan-events.ts',
  'apps/web/lib/release-rights/plan.ts',
  // JOV-16684: intent resolution, tool results and router dispatch emit no markup.
  'apps/web/lib/voice-gateway/navigation-request.ts',
  'apps/web/lib/voice-gateway/navigation-tool.ts',
  'apps/web/lib/voice-gateway/use-voice-navigation.ts',
  // JOV-16685: alert growth validation hook wires ids/focus only; AlertGrowthLanding story captures pixels.
  'apps/web/components/features/alerts/useAlertGrowthValidation.ts',
  // iOS eyes-free readback processing and its unit test emit no rendered UI.
  'apps/ios/Jovie/Core/ChatRepository.swift',
  'apps/ios/Jovie/Core/VoiceCaptureContracts.swift',
  'apps/ios/JovieTests/ChatRepositoryTests.swift',
  // JOV-16584: telemetry dispatch has no rendered output.
  'apps/ios/Jovie/Core/Observability/Observability.swift',
  // Event-name and level enums for that telemetry; nothing here draws.
  'apps/ios/Jovie/Core/Observability/ObservabilityTypes.swift',
  // GitHub App installation permission helpers return token payloads, not UI.
  'apps/web/lib/github/hud-token.server.ts',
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
  // JOV-16117: agent skill discovery serves JSON/Markdown; the route contract checks response bytes and digest.
  'apps/web/app/.well-known/agent-skills/[name]/SKILL.md/route.ts',
  'apps/web/app/.well-known/agent-skills/index.json/route.ts',
  'apps/web/lib/agent-ready/discovery.ts',
  // JOV-14353: CLI screenshot intake writes reference artifacts and emits no app markup.
  'apps/web/lib/agent-os/design-reference-corpus/intake/guard.ts',
  'apps/web/lib/agent-os/design-reference-corpus/intake/run.ts',
  'apps/web/lib/agent-os/design-reference-corpus/intake/spend.ts',
  'apps/web/lib/agent-os/design-taste-jury/rubric.ts',
  'apps/web/lib/agent-os/design-taste-jury/types.ts',
  // JOV-16672: the dashboard approval endpoint returns JSON; profile-approval-queue.test.ts proves decision behavior.
  'apps/web/app/api/dashboard/approvals/[id]/route.ts',
  // JOV-12667: response handlers, analytics, and storage fetches emit no markup.
  'apps/web/app/api/connectors/suggested-actions/[id]/approve/route.ts',
  'apps/web/app/api/connectors/suggested-actions/[id]/reject/route.ts',
  'apps/web/app/api/connectors/suggested-actions/[id]/revise/route.ts',
  'apps/web/app/api/dsp/catalog-scan/route.ts',
  'apps/web/app/api/dsp/matches/[id]/confirm/route.ts',
  // Distributor coverage source metadata is read only by the DSP unit test.
  'apps/web/lib/dsp-coverage/distributor-stores.json',
  'apps/web/app/api/link/[id]/route.ts',
  'apps/web/app/api/profile/pac-event/route.ts',
  // JOV-17052: click ingestion returns JSON and writes analytics only.
  'apps/web/app/api/track/route.ts',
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
  // JOV-17837: the presence-build tick returns JSON. The chat page that polls it
  // stays a capture input; presence-build.test.ts covers the route.
  'apps/web/app/api/onboarding/presence-build/route.ts',
  // Cron validates promotion evidence and writes aggregation results.
  'apps/web/lib/onboarding/promotion-gate.ts',
  'apps/web/lib/onboarding/script-aggregation.ts',
  // JOV-16647: pathname predicate for the no-profile redirect; returns a
  // boolean, no markup. ProfileCompletionRedirect carries the capture.
  'apps/web/app/app/(shell)/account-level-settings-routes.ts',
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
  // Outbound fetch wrappers (timeout, Retry-After retries); bounded-fetch tests prove behavior.
  'apps/web/lib/http/bounded-fetch.ts',
  'apps/web/lib/http/server-fetch.ts',
  'apps/web/lib/http/parse-json.ts',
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
  'apps/web/lib/api/public-agent-openapi.ts',
  'apps/web/lib/api/smart-link-openapi.ts',
  'apps/web/lib/api/v1/openapi-types.ts',
  'apps/web/lib/api/v1/openapi.ts',
  // Post-auth navigation bookkeeping (window.location); no markup. Its
  // callers in components/features/auth/ are captured on /signin.
  'apps/web/lib/auth/same-document-redirect.ts',
  'apps/web/lib/mobile/session-auth.ts',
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
  // Test-account lease service, its cron-bearer routes and the scheduled
  // cleanup job: HTTP and SQL only, certified by their PGlite proof tests.
  'apps/web/app/api/cron/cleanup-dogfood-accounts/route.ts',
  'apps/web/app/api/cron/frequent/route.ts',
  // Count-only CRM baseline read by the daily-maintenance cron: SQL and a
  // stderr line only, certified by its guard unit tests (JOV-17531).
  'apps/web/lib/metrics/crm-network.server.ts',
  'apps/web/app/api/internal/test-accounts/release/route.ts',
  'apps/web/app/api/internal/test-accounts/route.ts',
  'apps/web/lib/accounts/dogfood-tmp-cleanup.ts',
  'apps/web/lib/accounts/test-account-cleanup-run.server.ts',
  'apps/web/lib/accounts/test-account-lease-access.ts',
  'apps/web/lib/accounts/test-account-lease-client.ts',
  'apps/web/lib/accounts/test-account-lease.ts',
  'apps/web/lib/cron/outreach-batch-size.ts',
  // Shipped-fix deploy stamp fired from the frequent cron: one idempotent
  // bearer POST, no markup and no rendering consumer. The boot and cron
  // suites prove both halves of the move.
  'apps/web/lib/recovery/shipped-fix-stamp-cron.server.ts',
  ...OVIE_HOME_DATA_FILES,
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
  ...OVIE_HOME_WIRING_FILES,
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
  ...CONNECTOR_BILLING_FILES,
  ...PUBLIC_METADATA_CACHE_FILES,
  ...OVIE_DATA_FILES,
  // Lead intake and batch qualification parse and score data on the server.
  'apps/web/lib/leads/buyer-signals.ts',
  'apps/web/lib/leads/public-link-observation.ts',
  'apps/web/lib/leads/public-link-page-parsers.ts',
  // JOV-17822: the lead search calls the provider and records its quota outage
  // on the server; it renders nothing. search-quota-outage.test.ts covers it.
  'apps/web/lib/leads/discovery.ts',
  'apps/web/lib/leads/google-cse.ts',
  'apps/web/lib/leads/search-quota-pause.ts',
  'apps/web/lib/privacy/data-classes.ts',
  'apps/web/lib/db/client/connection.ts',
  'apps/web/lib/db/client/schema-db.ts',
  'apps/web/lib/db/client/types.ts',
  'apps/web/lib/db/creator-documents/task-recording.ts',
  // JOV-16787 maps selection positions and keeps quotes without rendering.
  'apps/web/lib/creator-documents/comment-anchor.ts',
  'apps/web/lib/db/fleet-task-scope.ts',
  'apps/web/lib/db/schema/action-executions.ts',
  'apps/web/lib/db/schema/api-keys.ts',
  'apps/web/lib/db/schema/creator-person-facts.ts',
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
  // Canonical-surface, design-taste and screenshot registries (TRU-01 audit):
  // no route renders them; check-screenshot-catalog.ts and suites prove them.
  'apps/web/lib/agent-os/design-taste-jury/benchmarks.ts',
  'apps/web/lib/canonical-surfaces.ts',
  // Model id constants for the screenshot defect review; renders nothing.
  'apps/web/lib/agent-os/visual-defects/checklist.ts',
  'apps/web/lib/agent-os/visual-defects/review-image.ts',
  // Muse listing readiness + trust-surface-visual receipt emitter: JSON data
  // over route-DOM artifacts; no route renders them; suites + CLI prove (MAR-9).
  'apps/web/lib/agent-distribution/readiness.ts',
  'apps/web/lib/agent-distribution/trust-surface-visual.ts',
  'apps/web/lib/domain/write-registry.json',
  'apps/web/lib/entitlements/server.ts',
  // Server-side flag decisions: they return values and render nothing.
  'apps/web/lib/flags/registry.ts',
  'apps/web/lib/flags/server.ts',
  ...INGESTION_FLOW_FILES,
  // Repository guidance; no rendered route or application import consumes it.
  'apps/web/app/exp/README.md',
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
  // Provisioning is invoked only by the private launch operator CLI.
  'apps/web/lib/synthetic/provision-private-launch-fixture.server.ts',
  // Used by the standalone /you seed CLI and its tests.
  'apps/web/lib/synthetic/you-proof-db-store.ts',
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
  // Server-only generation, receipt logging, and Printful persistence.
  // Merch cards that display the results retain their own visual routing.
  'apps/web/lib/merch/design-generation.ts',
  'apps/web/lib/merch/generation-receipts.ts',
  'apps/web/lib/merch/mockup-enrichment.ts',
  // Today email HTML and signed review links have no browser route.
  'apps/web/lib/content-universe/review-token.ts',
  'apps/web/lib/content-universe/today-email.ts',
  // Smart link catalog sources: data only (JOV-16519).
  'apps/web/lib/music-resolver/in-house-contracts.ts',
  'apps/web/lib/music-resolver/in-house-sources.ts',
  'apps/web/lib/music-resolver/in-house.ts',
  'apps/web/lib/music-resolver/match-confidence.ts',
  'apps/web/lib/music-resolver/track-name-match.ts',
  'apps/web/lib/music-resolver/version-classifier.ts',
  'apps/web/lib/music-resolver/waterfall/adapters.ts',
  'apps/web/lib/music-resolver/waterfall/identity.ts',
  'apps/web/lib/music-resolver/waterfall/metadata.ts',
  'apps/web/lib/music-resolver/waterfall/public-http.ts',
  'apps/web/lib/music-resolver/waterfall/runner.ts',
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
  // JOV-16631 adds comp card storage without any rendering consumers.
  'apps/web/lib/db/schema/creator-comp-cards.ts',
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
  'apps/web/app/api/webhooks/resend/event-effects.ts',
  'apps/web/app/api/webhooks/resend/route.ts',
  'apps/web/lib/youtube-library/classify.ts',
  // Audio upload matching and ISRC/query parsing (JOV-16718) compute data
  // before any UI receives it. The matcher and parser unit suites cover them.
  'apps/web/lib/audio/match-audio-upload.ts',
  'apps/web/lib/smart-link-mvp/parse-input.ts',
  'apps/web/lib/youtube-library/isrc.ts',
  ...SMART_LINK_FILES,
  ...REASONING_JOB_FILES,
  ...PIPELINE_BACKEND_FILES,
  ...PRIVACY_DATA_FILES,
  ...EXTENSION_BACKEND_FILES,
  // JOV-17313: canary HTTP evaluation and Vercel edge classification return receipts, not UI.
  'apps/web/lib/canaries/m2-revenue-path.ts',
  'apps/web/lib/canaries/vercel-edge.ts',
]);
