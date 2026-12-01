import 'server-only';

const MANAGEMENT_PREFIXES = [
  'booking@',
  'mgmt@',
  'management@',
  'agent@',
  'press@',
  'publicity@',
];

const BIO_KEYWORDS = [
  'represented by',
  'booking:',
  'management:',
  'for bookings',
  'for inquiries',
  'press contact',
];

export interface RepresentationResult {
  hasRepresentation: boolean;
  signal: string | null;
}

export function detectRepresentation(
  email: string | null,
  bio: string | null
): RepresentationResult {
  if (email) {
    const lower = email.toLowerCase();
    for (const prefix of MANAGEMENT_PREFIXES) {
      if (lower.startsWith(prefix)) {
        return { hasRepresentation: true, signal: `Email prefix: ${prefix}` };
      }
    }
  }

  if (bio) {
    const lowerBio = bio.toLowerCase();
    for (const keyword of BIO_KEYWORDS) {
      if (lowerBio.includes(keyword)) {
        return { hasRepresentation: true, signal: `Bio keyword: ${keyword}` };
      }
    }
  }

  return { hasRepresentation: false, signal: null };
}

export interface RepresentationCredit {
  role: 'management' | 'booking' | 'label' | 'publisher';
  name: string;
}

const CREDIT_PATTERN =
  /\b(?:(management|mgmt|booking|label|publisher|publishing)\s*:|(represented by|managed by|published by)\s+)/gi;

export function collectRepresentation(input: {
  bio?: string | null;
  contactEmail?: string | null;
  labels?: readonly (string | null | undefined)[];
}): { credits: RepresentationCredit[]; contactDomain: string | null } {
  const bio = input.bio ?? '';
  const markers = [...bio.matchAll(CREDIT_PATTERN)];
  const credits: RepresentationCredit[] = [];
  for (const [index, marker] of markers.entries()) {
    const roleText = (marker[1] ?? marker[2]).toLowerCase();
    const role =
      roleText === 'booking' || roleText === 'label'
        ? roleText
        : ['publisher', 'publishing', 'published by'].includes(roleText)
          ? 'publisher'
          : 'management';
    const name = bio
      .slice(marker.index + marker[0].length, markers[index + 1]?.index)
      .split(/[\n\r|;•]/, 1)[0]
      .trim()
      .replace(/^[\s–—-]+|[\s–—-]+$/g, '');
    if (name && !/[@/:]/.test(name)) credits.push({ role, name });
  }

  for (const label of input.labels ?? []) {
    const name = label?.trim();
    if (name) credits.push({ role: 'label', name });
  }

  return {
    credits,
    contactDomain: representationEmailDomain(input.contactEmail),
  };
}

export function representationEmailDomain(
  email: string | null | undefined
): string | null {
  return (
    email
      ?.trim()
      .toLowerCase()
      .match(/^[^\s@]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)\.?$/)?.[1] ?? null
  );
}
