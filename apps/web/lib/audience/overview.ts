import { renderAudienceEventSentence } from '@/lib/audience/activity-grammar';
import { getFallbackName } from '@/lib/utils/audience';
import { safeDecodeURIComponent } from '@/lib/utils/string-utils';
import type { AudienceAction, AudienceMember } from '@/types';

export const AUDIENCE_GROWTH_DAYS = 90;
export const AUDIENCE_RECENT_DAYS = 30;
export const AUDIENCE_OVERVIEW_PEOPLE_LIMIT = 20;

const MS_PER_DAY = 86_400_000;

export interface AudienceGrowthDay {
  /** UTC calendar day, YYYY-MM-DD. */
  readonly day: string;
  /** Named people first seen on that day. */
  readonly count: number;
}

export interface AudienceOverviewSummary {
  /** Everyone who has left a name or contact (type is not anonymous). */
  readonly peopleCount: number;
  /** Named people first seen in the last AUDIENCE_RECENT_DAYS days. */
  readonly recentPeopleCount: number;
  /** Visitors who have not left a name. */
  readonly anonymousCount: number;
  /** Cumulative named people per day, oldest first, ending at peopleCount. */
  readonly growth: readonly number[];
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
    if (day < firstKey || count <= 0) continue;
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
    return `Nobody new in the last ${AUDIENCE_RECENT_DAYS} days.`;
  }
  if (recentPeopleCount === 1) {
    return `1 person joined in the last ${AUDIENCE_RECENT_DAYS} days.`;
  }
  return `${formatAudienceCount(recentPeopleCount)} joined in the last ${AUDIENCE_RECENT_DAYS} days.`;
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
  const rendered = renderAudienceEventSentence(action);
  if (rendered.kind !== 'sentence') return null;
  if (action.eventType === 'profile_visited') return 'Visited your profile';
  const isLegacy = rendered.icon === 'Sparkles';
  const text = isLegacy
    ? (action.label?.trim() ?? '')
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
