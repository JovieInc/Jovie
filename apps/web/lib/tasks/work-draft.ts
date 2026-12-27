import { APP_ROUTES } from '@/constants/routes';
import {
  getCacheGeneration,
  getCacheScope,
} from '@/lib/queries/cache-isolation';

export type WorkTaskDraft = { title: string; releaseId?: string };
let pending: { draft: WorkTaskDraft; scope: string } | undefined;
function scopeKey(profileId: string) {
  const scope = getCacheScope();
  return scope.ready &&
    scope.userId &&
    scope.sessionId &&
    scope.profileId === profileId
    ? JSON.stringify([getCacheGeneration(), scope])
    : null;
}
// Keep private text out of URLs and persisted storage. Only Save calls createTask.
export function openWorkTask(
  draft: WorkTaskDraft,
  profileId: string,
  router: { push: (path: string) => void }
) {
  const scope = scopeKey(profileId);
  if (!scope) return false;
  pending = { draft, scope };
  router.push(APP_ROUTES.TASKS);
  return true;
}
export function consumeWorkTask(profileId?: string) {
  const item = pending;
  pending = undefined;
  return item && profileId && item.scope === scopeKey(profileId)
    ? item.draft
    : undefined;
}
