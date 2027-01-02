import type { StatusGlyphState } from '@jovie/ui';
import { formatMeasuredAge } from '@/components/molecules/MeasuredValue';
import {
  type CaptainStatus,
  type FactoryPlan,
  type FactoryPulse,
  readingAgeMs,
} from './contract';

export const PULSE: Record<
  FactoryPulse['state'],
  { readonly title: string; readonly glyph: StatusGlyphState }
> = {
  moving: { title: 'Moving', glyph: 'success' },
  slow: { title: 'Slow', glyph: 'warning' },
  stopped: { title: 'Stopped', glyph: 'error' },
  'no-reading': { title: 'No fresh reading', glyph: 'error' },
};

export const CAPTAIN_STATUS: Record<
  CaptainStatus,
  { readonly label: string; readonly glyph: StatusGlyphState }
> = {
  working: { label: 'Working', glyph: 'working' },
  waiting: { label: 'Waiting', glyph: 'pending' },
  idle: { label: 'Idle', glyph: 'idle' },
  failed: { label: 'Failed', glyph: 'failed' },
  archived: { label: 'Archived', glyph: 'canceled' },
  missing: { label: 'Missing', glyph: 'unknown' },
};

export function ago(
  iso: string | null | undefined,
  now: number
): string | null {
  const age = readingAgeMs(iso, now);
  if (age === null) return null;
  const text = formatMeasuredAge(age);
  return text === 'now' ? 'just now' : `${text} ago`;
}

export function oldestReading(
  plans: readonly FactoryPlan[] | undefined | null
): string | null {
  return (
    plans
      ?.map(plan => plan.observedAt)
      .sort()
      .at(0) ?? null
  );
}

export function pulseDetail(pulse: FactoryPulse, now: number): string {
  const last = ago(pulse.lastSignAt, now);
  if (pulse.state === 'no-reading') {
    return last
      ? `Can't tell if the captains are working. Last merge ${last}.`
      : "Can't tell if the captains are working.";
  }
  return last
    ? `Last sign of work ${last}.`
    : 'No sign of work in this reading.';
}
