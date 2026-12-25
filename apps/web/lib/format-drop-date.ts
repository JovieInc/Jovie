import { releaseDaysAway } from './discography/release-phase';

/**
 * Tone bucket returned alongside the drop-date label. Consumers map this
 * to a chip color: `past` is muted neutral, `soon` is amber, `future` is
 * the calm default surface.
 */
export type DropDateTone = 'past' | 'soon' | 'future';

/**
 * Format a release drop date as `{ label, tone }` for use with the
 * `DropDateChip` primitive (or any drop-date status surface). The label
 * mirrors English release-calendar phrasing:
 *
 * - past >1 day and <1 year → `"Nd ago"` (past)
 * - past >=1 year → `"Ny ago"` (past)
 * - past 1 day → `"Yesterday"` (past)
 * - today → `"Today"` (soon)
 * - tomorrow → `"Tomorrow"` (soon)
 * - within a week → `"Launches in Nd"` (soon)
 * - within a month → `"Launches in Nd"` (future)
 * - beyond a month → localised absolute `"Launches Apr 27"` (future)
 *
 * `now` defaults to `new Date()`. Pass a fixed instant for snapshot tests
 * or fixed-time previews.
 *
 * @example
 * dropDateMeta('2026-04-30', new Date('2026-04-25'))
 * // { label: 'Launches in 5d', tone: 'soon' }
 *
 * dropDateMeta('2026-04-22', new Date('2026-04-25'))
 * // { label: '3d ago', tone: 'past' }
 */
export function dropDateMeta(
  iso: string,
  now: Date = new Date()
): { label: string; tone: DropDateTone } {
  const date = new Date(iso);
  const days = releaseDaysAway(date, now);
  if (!Number.isFinite(days)) return { label: '', tone: 'future' };
  if (days < -1) {
    const pastDays = Math.abs(days);
    if (pastDays >= 365) {
      return {
        label: `${Math.max(1, Math.round(pastDays / 365))}y ago`,
        tone: 'past',
      };
    }
    return { label: `${pastDays}d ago`, tone: 'past' };
  }
  if (days === -1) return { label: 'Yesterday', tone: 'past' };
  if (days === 0) return { label: 'Today', tone: 'soon' };
  if (days === 1) return { label: 'Tomorrow', tone: 'soon' };
  if (days <= 7) return { label: `Launches in ${days}d`, tone: 'soon' };
  if (days <= 30) return { label: `Launches in ${days}d`, tone: 'future' };
  return {
    label: `Launches ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}`,
    tone: 'future',
  };
}
