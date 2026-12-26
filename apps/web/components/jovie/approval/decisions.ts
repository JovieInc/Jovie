import type { ProfileSuggestion } from '@/app/api/suggestions/route';
import { RELEASE_DRAFT_SEND_CONFIRMATION } from '@/lib/approvals/release-draft-steps';
import type { Approval, Decision } from './approval';

export async function suggestedLinks(
  profileId: string,
  signal: AbortSignal
): Promise<Approval[]> {
  const response = await fetch(
    `/api/suggestions?profileId=${encodeURIComponent(profileId)}`,
    { signal }
  );
  if (response.status === 403) return [];
  if (!response.ok) throw new Error('Cannot load suggestions');
  const data: { success: boolean; suggestions: ProfileSuggestion[] } =
    await response.json();
  if (!data.success) throw new Error('Cannot load suggestions');
  const items: Approval[] = [];
  for (const { type, id, title, subtitle, externalUrl } of data.suggestions) {
    if (
      type === 'social_link' ||
      type === 'playlist_fallback' ||
      type === 'dsp_match'
    ) {
      items.push({
        kind: type,
        profileId,
        id,
        name: title,
        detail: subtitle || externalUrl || 'Review this link',
      });
    }
  }
  return items;
}

async function post(url: string, body: object) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error('Decision failed');
  const result = await response.json();
  if (result.success !== true && result.ok !== true && !result.action)
    throw new Error('Decision unconfirmed');
}

export async function decide(
  item: Approval,
  decision: Decision,
  reason: string
) {
  const yes = decision === 'approve';
  const id = encodeURIComponent(item.id);
  switch (item.kind) {
    case 'task': {
      const { updateTask } = await import(
        '@/app/app/(shell)/dashboard/tasks/task-actions'
      );
      const status = yes ? 'done' : 'cancelled';
      const result = await updateTask(item.id, {
        expectedMutationVersion: item.version,
        status,
      });
      if (result.status !== status) throw new Error('Task changed');
      return;
    }
    case 'profile':
      return post(`/api/dashboard/approvals/${id}`, {
        decision: yes ? 'approved' : 'rejected',
      });
    case 'draft':
      return post(`/api/approvals/${id}/decision`, {
        decision: yes ? 'accept' : 'decline',
        revision: item.revision,
        content:
          yes && item.sms ? { confirm: RELEASE_DRAFT_SEND_CONFIRMATION } : null,
      });
    case 'youtube':
      return post(
        `/api/youtube-library/links/${id}/${decision}`,
        yes ? {} : { rejectionReason: reason }
      );
    case 'dsp_match':
      return post(`/api/dsp/matches/${id}/${yes ? 'confirm' : 'reject'}`, {
        profileId: item.profileId,
      });
    case 'social_link':
      return post(`/api/suggestions/social-links/${id}/${decision}`, {
        profileId: item.profileId,
      });
    case 'playlist_fallback':
      return post(`/api/suggestions/playlist-fallback/${id}/${decision}`, {
        profileId: item.profileId,
      });
  }
}
