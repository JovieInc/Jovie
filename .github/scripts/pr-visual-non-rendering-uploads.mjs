// Presigned upload-token surfaces that emit no markup (TIM-221).
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const UPLOAD_TOKEN_FILES = [
  // Upload-token routes answer a presigned Blob token as JSON and never reach
  // a page; the per-route suites prove the 429 path and that no token is
  // minted on denial, and upload-token-rate-limit-guard.test.ts keeps every
  // new upload-token route metered.
  'apps/web/app/api/chat/files/upload-token/route.ts',
  'apps/web/app/api/inbox/founder-reviews/upload-token/route.ts',
  'apps/web/app/api/library/audio/upload-token/route.ts',
  'apps/web/app/api/promo-downloads/upload-token/route.ts',
  'apps/web/app/api/workflow-captures/[id]/upload-token/route.ts',
  // Shared minting helper and limiter: JSON responses and limiter values only.
  'apps/web/lib/blob-presigned-route.ts',
  'apps/web/lib/rate-limit/upload-token-limiter.ts',
];
