// JOV-17313: per-account cost limits. JSON route handlers return the same
// bodies or a standard 429; the two chat tools return their existing
// RATE_LIMITED result shape. Route, tool and limiter unit tests certify them.
export const PER_ACCOUNT_RATE_LIMIT_FILES = [
  'apps/web/app/api/admin/batch-ingest/route.ts',
  'apps/web/app/api/admin/leads/[id]/refresh-evidence/route.ts',
  'apps/web/app/api/admin/leads/discover/route.ts',
  'apps/web/app/api/admin/leads/qualify/route.ts',
  'apps/web/app/api/chat/audio/route.ts',
  'apps/web/app/api/chat/conversations/[id]/messages/route.ts',
  'apps/web/app/api/chat/files/upload-token/route.ts',
  'apps/web/app/api/images/convert/route.ts',
  'apps/web/app/api/inbox/founder-reviews/upload-token/route.ts',
  'apps/web/app/api/insights/generate/route.ts',
  'apps/web/app/api/library/audio/upload-token/route.ts',
  'apps/web/app/api/promo-downloads/confirm/route.ts',
  'apps/web/app/api/promo-downloads/upload-token/route.ts',
  'apps/web/app/api/workflow-captures/[id]/upload-token/route.ts',
  'apps/web/lib/ai/tools/voice-promo.ts',
  'apps/web/lib/chat/tools/retouch-image.ts',
  'apps/web/lib/rate-limit/user-cost-config.ts',
  'apps/web/lib/rate-limit/user-cost-limiters.ts',
  // Teleprompter upload-intent accounting: durable quota reservation, Redis
  // scripts and cleanup emit no markup; upload-intents and store suites cover them.
  'apps/web/lib/teleprompter/takes/errors.ts',
  'apps/web/lib/teleprompter/takes/storage-origin.ts',
  'apps/web/lib/teleprompter/takes/storage.ts',
  'apps/web/lib/teleprompter/takes/upload-intent-schema.ts',
  'apps/web/lib/teleprompter/takes/upload-intent-scripts.ts',
  'apps/web/lib/teleprompter/takes/upload-intent-store.ts',
  'apps/web/lib/teleprompter/takes/upload-intents.ts',
  // Signed upload URLs return JSON only; the upload token route tests cover them.
  'apps/web/lib/blob-presigned.ts',
  // The storage completion callback returned JSON only and is deleted. Deleted
  // paths stay listed so their removal does not request a capture.
  'apps/web/app/api/webhooks/blob/teleprompter-takes/route.ts',
  'apps/web/lib/teleprompter/takes/upload-completion.ts',
  // Stored-size checks run in the frequent job and return no markup;
  // stored-size-check.test.ts covers them.
  'apps/web/lib/blob/stored-size.ts',
  'apps/web/lib/blob/stored-size-check.ts',
  'apps/web/lib/blob/upload-cleanup-cron.ts',
];
