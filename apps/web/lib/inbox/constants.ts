/**
 * Jovie Inbox constants — email domain, category-to-role mapping, territory specificity.
 */

import { EMAIL_STREAM_REGISTRY } from '@/lib/email/streams';

/** The domain used for artist inbound email addresses (the inbox stream's domain). */
export const INBOX_DOMAIN =
  EMAIL_STREAM_REGISTRY.streams.inbox.fromDomain ?? '';

/** Maximum inbound emails per artist per hour before rate limiting kicks in. */
export const INBOUND_RATE_LIMIT_PER_HOUR = 100;

/**
 * Maps AI email categories to creator contact roles for routing.
 * If a category maps to null, no automatic routing is attempted.
 */
export const CATEGORY_TO_CONTACT_ROLE: Record<string, string | null> = {
  booking: 'bookings',
  music_collaboration: 'music_collaboration',
  brand_partnership: 'brand_partnerships',
  management: 'management',
  business: 'management',
  press: 'press_pr',
  fan_mail: 'fan_general',
  personal: 'fan_general',
  spam: null,
  other: null,
};

export { getTerritorySpecificity, TERRITORY_SPECIFICITY } from './territory';

/**
 * Normalize email subject by stripping Re:/Fwd: prefixes and trimming whitespace.
 */
export function normalizeSubject(subject: string | null | undefined): string {
  if (!subject) return '';
  return subject
    .replaceAll(/^(re|fw|fwd)\s*:\s*/gi, '')
    .replaceAll(/^(re|fw|fwd)\s*:\s*/gi, '') // Handle double prefixes
    .trim();
}
