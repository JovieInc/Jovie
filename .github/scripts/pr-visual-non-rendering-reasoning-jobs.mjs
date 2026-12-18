// Reasoning-job workflow (JOV-17528): Linear and GitHub calls, a signed JSON
// host bridge and pure contract helpers, no paint. tests/unit/reasoning-jobs
// certifies behavior.
export const REASONING_JOB_FILES = new Set([
  'apps/web/app/api/internal/reasoning-jobs/activity/route.ts',
  'apps/web/lib/reasoning-jobs/contract.ts',
  'apps/web/lib/reasoning-jobs/host-activity.server.ts',
  'apps/web/lib/reasoning-jobs/linear.server.ts',
  'apps/web/lib/reasoning-jobs/start.server.ts',
]);
