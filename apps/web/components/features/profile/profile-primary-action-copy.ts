/**
 * Pure label helpers for the profile primary action card. Extracted so the
 * card file stays under the company size budget.
 */
import type { TourDateViewModel } from '@/lib/tour-dates/types';

function toDateValue(value: string | Date | null | undefined) {
  if (!value) return null;
  const next = value instanceof Date ? new Date(value) : new Date(value);
  return Number.isNaN(next.getTime()) ? null : next;
}

export function getMonthLabel(date: string) {
  const dateValue = toDateValue(date);
  if (!dateValue) {
    return '';
  }

  return new Intl.DateTimeFormat('en-US', { month: 'short' }).format(dateValue);
}

export function getDayLabel(date: string) {
  const dateValue = toDateValue(date);
  if (!dateValue) {
    return '';
  }

  return new Intl.DateTimeFormat('en-US', { day: 'numeric' }).format(dateValue);
}

export function getTourLocationLabel(tourDate: TourDateViewModel) {
  return [tourDate.city, tourDate.region].filter(Boolean).join(', ');
}
