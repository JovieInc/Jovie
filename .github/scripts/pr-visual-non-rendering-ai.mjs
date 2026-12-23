// Explicit server-side AI paths. UI consumers retain their own capture routes.
export const AI_BACKEND_FILES = [
  // Cached model context and tool selection are server-only.
  'apps/web/lib/chat/cached-system-messages.ts',
  'apps/web/lib/chat/chat-tool-inventory.ts',
  // Model routing data and the Workers AI provider map: server-side model
  // choice, no route renders them (unit tests in tests/unit/lib/ai prove them).
  'apps/web/lib/ai/routing.json',
  'apps/web/lib/ai/workers-ai.ts',
  'apps/web/lib/ai/tools/bio-text.ts',
  'apps/web/lib/ai/tools/extract-bio-candidate.ts',
  'apps/web/lib/ai/tools/import-bio-from-url.ts',
  'apps/web/lib/chat/request-validation.ts',
  // Server turn execution and model constants; the assistant-bar A/B
  // eval proves reply quality, a chat screenshot cannot.
  'apps/web/lib/chat/run.ts',
  // Which attachment parts a model receives (server-only model input);
  // attachment-policy.test.ts and run.attachments.test.ts prove it.
  'apps/web/lib/chat/attachment-policy.ts',
  // Attachment confirmation returns metadata and prepares server-side playback.
  'apps/web/app/api/chat/files/confirm/route.ts',
  'apps/web/lib/chat/video-playback.ts',
  'apps/web/lib/constants/ai-models.ts',
  'apps/web/lib/chat/system-prompt.ts',
  'apps/web/lib/chat/tool-schemas.ts',
  'apps/web/lib/chat/tools/tasks.ts',
  'apps/web/lib/chat/types.ts',
  'apps/web/lib/eval/turn-outcome.ts',
  // JOV-16524: Gateway attribution, probes and structured generation.
  'apps/web/lib/ai/sdk.ts',
  'apps/web/lib/ai/telemetry.ts',
  'apps/web/lib/ai/web-ai-health.ts',
  // Daily Gateway/ElevenLabs spend caps and credit failover: server-only budget
  // checks with no markup; their unit suites prove the cap behavior.
  'apps/web/lib/ai/credit-failover.ts',
  'apps/web/lib/ai/elevenlabs-paid-call.ts',
  'apps/web/lib/ai/gateway-spend.ts',
  'apps/web/lib/ai/tools/voice-clone.ts',
  'apps/web/lib/interviews/summarize.ts',
  'apps/web/lib/playlists/generate-concept.ts',
  'apps/web/lib/release-tasks/classify-task-cluster.ts',
  // JOV-16549: the provider test covers Gateway eligibility.
  'apps/web/lib/services/retouching/provider-gemini.ts',
  // JOV-16108: merch feedback miner turns picks into eval cases; server-only,
  // feedback-cases.test.ts proves it.
  'apps/web/lib/merch/feedback-cases.ts',
  // JOV-16952: landed-PR SQL and cost receipt classification; no markup.
  'apps/web/lib/coding-agent-runs/cost-per-landed-pr.ts',
  'apps/web/lib/coding-agent-runs/cost-receipts.ts',
  // Reference notes the chat model reads; replies capture with the chat surface.
  'apps/web/lib/chat/knowledge/topics/playlist-strategy.md',
  'apps/web/lib/chat/knowledge/topics/profile-optimization.md',
  'apps/web/lib/chat/knowledge/topics/release-strategy.md',
];
