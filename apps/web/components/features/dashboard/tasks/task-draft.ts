import { getCacheScope } from '@/lib/queries/cache-isolation';

let draft: { title: string; profileId: string } | null = null;

export function stageTaskDraft(title: string) {
  const { profileId } = getCacheScope();
  if (!profileId) return false;
  draft = { title, profileId };
  return true;
}

export function consumeTaskDraft(profileId: string) {
  const pending = draft;
  draft = null;
  return pending?.profileId === profileId ? pending.title : null;
}
