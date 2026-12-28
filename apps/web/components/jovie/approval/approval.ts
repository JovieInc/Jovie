import type { ReleaseDraftInboxItem } from '@/lib/approvals/release-draft-item';

export type Decision = 'approve' | 'reject';

export type Approval = {
  id: string;
  actionable?: boolean;
  name: string;
  detail: string;
  deadline?: number;
  show?: boolean;
} & (
  | { kind: 'task'; version: number }
  | { kind: 'profile' | 'youtube' }
  | { kind: 'draft'; revision: string; sms: boolean; audience: string }
  | {
      kind: 'social_link' | 'playlist_fallback' | 'dsp_match';
      profileId: string;
    }
);

export function keyOf(item: Approval) {
  return [
    item.kind,
    item.id,
    'version' in item ? item.version : 'revision' in item ? item.revision : '',
  ].join(':');
}

export function byDeadline(a: Approval, b: Approval) {
  return (
    (a.deadline ?? Infinity) - (b.deadline ?? Infinity) ||
    keyOf(a).localeCompare(keyOf(b))
  );
}

// A social caption can only be copied. An SMS needs a known, consenting audience.
export function actionableDrafts(
  drafts: readonly ReleaseDraftInboxItem[]
): Approval[] {
  return drafts.flatMap(({ id, title, revision, payload, send, facts }) => {
    if (
      send ||
      payload.hold ||
      payload.channel !== 'sms' ||
      payload.platform !== 'sms' ||
      !payload.body.trim() ||
      (payload.approxRecipients ?? 0) <= 0
    )
      return [];
    return [
      {
        kind: 'draft' as const,
        id,
        revision,
        name: title,
        detail: payload.body,
        sms: true,
        audience: facts.join(' '),
      },
    ];
  });
}
