import type { MetricReading } from '@/lib/analytics/invariants';
import type { AudienceAction, AudienceMember } from '@/types';

type LinkKind = 'track' | 'release' | 'sound' | 'video' | 'shop';
export type ProfileVisits =
  | Extract<MetricReading, { state: 'measured' }>
  | (Extract<MetricReading, { state: 'unreported' }> & {
      reason: LinkKind | 'unknown';
    });

const linkLabels = {
  track: 'Opened a song link',
  release: 'Opened a release link',
  sound: 'Opened a sound link',
  video: 'Opened a video link',
  shop: 'Opened a shop link',
};

function linkKind(action: AudienceAction): LinkKind | undefined {
  if (
    action.eventType !== 'content_checked_out' &&
    action.eventType !== 'link_clicked'
  )
    return;
  if (action.sourceLabel === 'Sounds Page' || action.platform === 'sounds_page')
    return 'sound';
  if (action.platform === 'shopify') return 'shop';
  const kind = action.properties?.contentType ?? action.objectType;
  if (
    kind === 'track' ||
    kind === 'release' ||
    kind === 'sound' ||
    kind === 'video' ||
    kind === 'shop'
  )
    return kind;
}

export function openedLinkLabel(action: AudienceAction) {
  const kind = linkKind(action);
  return kind && linkLabels[kind];
}

// Zero is also the insert default for action-only members. It cannot tell us
// whether a profile was ever loaded or whether tracking was blocked.
export function readProfileVisits(
  count: number | null | undefined,
  actions: readonly AudienceAction[] = []
): ProfileVisits {
  if (count != null && Number.isSafeInteger(count) && count > 0)
    return { state: 'measured', value: count };
  for (const action of actions) {
    const reason = linkKind(action);
    if (reason) return { state: 'unreported', reason };
  }
  return { state: 'unreported', reason: 'unknown' };
}

export function visitSummary(
  member: Pick<AudienceMember, 'visits' | 'latestActions'>
) {
  const reading = readProfileVisits(member.visits, member.latestActions);
  if (reading.state === 'measured')
    return reading.value === 1 ? '1 visit' : `${reading.value} visits`;
  return reading.reason === 'unknown' ? undefined : linkLabels[reading.reason];
}

// SQL filters and in-memory classifications use the same measured thresholds.
export const minimumVisits = { returning: 2, frequent: 3 } as const;
export function meetsVisitThreshold(
  reading: ProfileVisits,
  filter: keyof typeof minimumVisits
) {
  return reading.state === 'measured' && reading.value >= minimumVisits[filter];
}
