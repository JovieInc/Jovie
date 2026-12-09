/**
 * Date and label formatting for the desktop profile surface. Extracted so the
 * surface file stays under the company size budget.
 */

import { formatEventDateParts } from '@/lib/events/date';
import type { TourDateViewModel } from '@/lib/tour-dates/types';

export function toDateValue(value: Date | string | null | undefined) {
  if (!value) return null;

  if (value instanceof Date) {
    const next = new Date(value);
    return Number.isNaN(next.getTime()) ? null : next;
  }

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const next = dateOnlyMatch
    ? new Date(
        Number(dateOnlyMatch[1]),
        Number(dateOnlyMatch[2]) - 1,
        Number(dateOnlyMatch[3])
      )
    : new Date(value);

  return Number.isNaN(next.getTime()) ? null : next;
}

export function formatMonth(
  date: string | Date | null | undefined,
  timezone: string | null
) {
  return formatEventDateParts({ startDate: date, timezone })?.month ?? 'Soon';
}

export function formatDay(
  date: string | Date | null | undefined,
  timezone: string | null
) {
  return (
    formatEventDateParts({ startDate: date, timezone })?.day.padStart(2, '0') ??
    '—'
  );
}

// JOV-4429: each Tickets link needs a unique accessible name — tour lists
// often reuse one ticketing URL for every date, which otherwise renders as
// a duplicate CTA cluster to assistive tech and the copy-regression guard.
export function ticketLinkLabel(tourDate: TourDateViewModel) {
  return `Tickets for ${tourDate.venueName} on ${formatMonth(tourDate.startDate, tourDate.timezone)} ${formatDay(tourDate.startDate, tourDate.timezone)}`;
}

export function formatReleaseMeta(
  releaseType: string | null | undefined,
  releaseDate: string | Date | null | undefined
) {
  const year = toDateValue(releaseDate)?.getFullYear();
  const normalizedType =
    !releaseType || releaseType.length === 0
      ? 'Release'
      : releaseType
          .replaceAll('_', ' ')
          .replace(/^./, value => value.toUpperCase());

  return [normalizedType, year].filter(Boolean).join(' • ');
}
