import {
  displayReading,
  measuredValue,
  screenPair,
} from '@/lib/analytics/invariants';
import type { ChatUsageData } from '@/lib/queries/useChatUsageQuery';
import { createUsageMeterModel, type UsageMeterModel } from '@/lib/usage/model';

export function getWeeklyUsageModel(
  data: ChatUsageData
): UsageMeterModel | null {
  const [usedReading, limitReading] = screenPair('usage', {
    used: displayReading(data.used, false),
    limit: displayReading(data.weeklyLimit, false),
  });
  const used = measuredValue(usedReading);
  const limit = measuredValue(limitReading);
  if (used === undefined || limit === undefined) return null;
  return createUsageMeterModel({
    used,
    limit,
    remaining: data.remaining,
    resetAt: data.resetAt,
    warningRemaining: data.warningThreshold,
  });
}

export function formatResetAt(value: string | null | undefined): string {
  if (!value) return 'Reset timing unavailable';
  const resetAt = new Date(value);
  if (Number.isNaN(resetAt.getTime())) return 'Reset timing unavailable';

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(resetAt);
}

export function formatUsageResetTime(value: string | null | undefined): string {
  if (!value) return '—';
  const resetAt = new Date(value);
  if (Number.isNaN(resetAt.getTime())) return '—';

  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(resetAt);
}

/** Include the reset prefix only when a real timestamp is available. */
export function formatUsageResetLabel(
  value: string | null | undefined
): string {
  const formatted = formatResetAt(value);
  return formatted === 'Reset timing unavailable'
    ? formatted
    : `Resets ${formatted}`;
}
