import type { CreatorContact } from '@/lib/db/schema/profiles';
import { isPlaceholderValue, realValueOrUndefined } from './placeholder';

export type InquiryCategory = 'booking' | 'press';
export interface InquiryRecipient {
  category: InquiryCategory;
  name?: string;
  territories: string[];
}

export function inquiryRecipient(
  contact: CreatorContact
): InquiryRecipient | null {
  const { role, email, personName, companyName, isActive, territories } =
    contact;
  if (
    !isActive ||
    (role !== 'bookings' && role !== 'press_pr') ||
    !email ||
    !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) ||
    isPlaceholderValue(email.split('@')[0]) ||
    [personName, companyName].some(
      value => value?.trim() && isPlaceholderValue(value)
    )
  )
    return null;
  const name = realValueOrUndefined(personName);
  return {
    category: role === 'bookings' ? 'booking' : 'press',
    name: name?.includes('@') ? undefined : name,
    territories,
  };
}

export function publicInquiryRecipients(
  claimed: boolean,
  contacts: readonly CreatorContact[]
) {
  return claimed
    ? contacts
        .map(inquiryRecipient)
        .filter((item): item is InquiryRecipient => !!item)
    : [];
}

// The booking city describes the event. Press has no event location, so
// use the visitor's country, mirrored by the edge cookie for the sheet.
export function inquiryTerritory(city: string | null, country: string | null) {
  if (city?.trim()) return city.trim();
  if (!country || !/^[a-z]{2}$/i.test(country)) return null;
  const code = country.toUpperCase();
  if (code === 'US') return 'USA';
  if (code === 'GB') return 'UK';
  return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? null;
}
