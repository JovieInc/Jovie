export type Decision = 'approve' | 'reject';

export type Approval = {
  id: string;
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
