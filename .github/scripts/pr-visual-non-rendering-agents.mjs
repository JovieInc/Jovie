// Agent APIs, discovery documents, actions and design review data.
export const AGENTS_FILES = [
  'apps/web/app/api/agents/profiles/route.ts',
  'apps/web/app/api/music/mcp/route.ts',
  'apps/web/app/api/v1/actions/[actionId]/invoke/route.ts',
  'apps/web/app/api/v1/actions/route.ts',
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
  'apps/web/lib/db/schema/action-executions.ts',
  'apps/web/lib/rate-limit/agent-profile-config.ts',
  'apps/web/lib/rate-limit/agent-profile-limiters.ts',
  // JOV-16684: intent resolution, tool results and router dispatch emit no markup.
  'apps/web/lib/voice-gateway/navigation-request.ts',
  'apps/web/lib/voice-gateway/navigation-tool.ts',
  'apps/web/lib/voice-gateway/use-voice-navigation.ts',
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
  // JOV-12667: response handlers, analytics, and storage fetches emit no markup.
  'apps/web/app/api/connectors/suggested-actions/[id]/approve/route.ts',
  'apps/web/app/api/connectors/suggested-actions/[id]/reject/route.ts',
  'apps/web/app/api/connectors/suggested-actions/[id]/revise/route.ts',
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
];
