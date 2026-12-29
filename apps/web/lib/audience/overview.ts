import { renderAudienceEventSentence } from '@/lib/audience/activity-grammar';
import { openedLinkLabel } from '@/lib/audience/profile-visits';
import type { AudienceView } from '@/lib/nuqs';
import { getFallbackName } from '@/lib/utils/audience';
import { safeDecodeURIComponent } from '@/lib/utils/string-utils';
import type { AudienceAction, AudienceMember } from '@/types';

export const AUDIENCE_GROWTH_DAYS = 90;
const MS_PER_DAY = 86_400_000;

export interface AudienceGrowthDay {
  /** UTC calendar day, YYYY-MM-DD. */
  readonly day: string;
  /** Named people first seen on that day. */
  readonly count: number;
}

export interface AudienceOverviewSummary {
  readonly peopleCount: number;
  readonly baseline: number;
  readonly growth: readonly number[];
  readonly nowMs: number;
  readonly counts: Record<AudienceView, number>;
}

export function summarizeAudience(
  buckets: readonly { type: string; day: string | null; count: number }[],
  view: AudienceView,
  nowMs: number
): AudienceOverviewSummary {
  const counts = { identified: 0, all: 0, anonymous: 0, contacts: 0 };
  const daily: AudienceGrowthDay[] = [];
  let baseline = 0;
  for (const { type, day, count } of buckets) {
    const identified = type !== 'anonymous';
    const contact = type === 'email' || type === 'sms';
    counts.all += count;
    counts[identified ? 'identified' : 'anonymous'] += count;
    if (contact) counts.contacts += count;
    if (view === 'contacts' && !contact) continue;
    if (view === 'identified' && !identified) continue;
    if (view === 'anonymous' && identified) continue;
    if (day) daily.push({ day, count });
    else baseline += count;
  }
  const peopleCount = counts[view];
  const growth = buildCumulativeGrowth(daily, peopleCount, nowMs);
  return { counts, peopleCount, baseline, nowMs, growth };
}

function utcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Cumulative named-people series over the last `days` UTC days, ending at
 * `peopleCount` today. People first seen before the window form the start.
 */
export function buildCumulativeGrowth(
  daily: readonly AudienceGrowthDay[],
  peopleCount: number,
  nowMs: number,
  days: number = AUDIENCE_GROWTH_DAYS
): number[] {
  const keys: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    keys.push(utcDayKey(nowMs - offset * MS_PER_DAY));
  }
  const firstKey = keys[0] ?? '';
  const counts = new Map<string, number>();
  let inWindow = 0;
  for (const { day, count } of daily) {
    if (day < firstKey || day > utcDayKey(nowMs) || count <= 0) continue;
    counts.set(day, (counts.get(day) ?? 0) + count);
    inWindow += count;
  }
  let running = Math.max(0, peopleCount - inWindow);
  return keys.map(key => {
    running += counts.get(key) ?? 0;
    return running;
  });
}

export function formatAudienceCount(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

export function audiencePeopleNoun(count: number): string {
  return count === 1 ? 'person' : 'people';
}

/** One sentence that explains the headline number. */
export function describeAudienceGrowth(recentPeopleCount: number): string {
  if (recentPeopleCount <= 0) {
    return `Nobody new in the last ${AUDIENCE_GROWTH_DAYS} days.`;
  }
  if (recentPeopleCount === 1) {
    return `1 person first visited in the last ${AUDIENCE_GROWTH_DAYS} days.`;
  }
  return `${formatAudienceCount(recentPeopleCount)} first visited in the last ${AUDIENCE_GROWTH_DAYS} days.`;
}

/** The quiet closing line for visitors without a name. */
export function describeAnonymousVisitors(anonymousCount: number): string {
  const noun = anonymousCount === 1 ? 'visitor' : 'visitors';
  const verb = anonymousCount === 1 ? "hasn't" : "haven't";
  return `And ${formatAudienceCount(anonymousCount)} ${noun} who ${verb} left a name`;
}

export function getAudiencePersonName(
  member: Pick<AudienceMember, 'displayName' | 'type'>
): string {
  return member.displayName?.trim() || getFallbackName(member.type);
}

export function getAudiencePersonPlace(
  member: Pick<AudienceMember, 'geoCity' | 'geoCountry'>
): string | null {
  const raw = member.geoCity?.trim() || null;
  return raw ? safeDecodeURIComponent(raw) : null;
}

/** "Checked out Slow Weather on Spotify": the last thing a person did. */
export function describeAudienceLastAction(
  action: AudienceAction | undefined
): string | null {
  if (!action) return null;
  const link = openedLinkLabel(action);
  if (link) return link;
  if (action.eventType === 'subscription_created') return 'Joined your list';
  if (action.eventType === 'tour_date_checked_out' && action.objectLabel) {
    const title = action.objectLabel.replace(
      /, (\d{1,2}) ([A-Za-z]{3})$/,
      ', $2 $1'
    );
    return `Opened tickets for ${title}`;
  }
  const rendered = renderAudienceEventSentence(action);
  if (rendered.kind !== 'sentence') return null;
  if (action.eventType === 'profile_visited') return 'Visited your profile';
  const isLegacy = rendered.icon === 'Sparkles';
  if (
    !isLegacy &&
    (action.eventType === 'link_clicked' ||
      action.eventType === 'content_checked_out')
  ) {
    const platform =
      rendered.tokens.find(part => part.kind === 'platform')?.label ??
      action.platform?.trim();
    const title = action.objectLabel?.trim();
    const object =
      title && !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(title) ? title : 'a link';
    if (platform)
      return `Tapped ${object} on ${platform.toLowerCase() === 'spotify' ? 'Spotify' : platform}`;
    return `Tapped ${object}`;
  }
  const text = isLegacy
    ? ''
    : rendered.tokens
        .filter(part => part.kind !== 'actor')
        .map(part =>
          part.kind === 'verb' ? part.label.toLowerCase() : part.label
        )
        .join(' ')
        .trim();
  if (!text) return null;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
