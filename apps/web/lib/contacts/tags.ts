/**
 * Purpose and source tags for people in the canonical CRM (JOV-17532).
 *
 * Every person an agent sources for outreach is written to `contacts` with at
 * least one purpose tag (why we might activate them) and one source tag (where
 * they came from). See `canon/sources-of-truth.json` domain `people`.
 */

export const CONTACT_PURPOSE_TAGS = [
  'fundraising',
  'launch',
  'hiring',
  'customer',
] as const;

export const CONTACT_SOURCE_TAGS = [
  'gmail',
  'bookface',
  'speedrun',
  'x-archive',
  'waitlist',
  'lead',
  'profile',
] as const;

export const CONTACT_SEGMENTS = ['customer', 'network'] as const;

export type ContactPurposeTag = (typeof CONTACT_PURPOSE_TAGS)[number];
export type ContactSegment = (typeof CONTACT_SEGMENTS)[number];

const SLUG = '[a-z0-9]+(?:-[a-z0-9]+)*';
const PURPOSE_PATTERN = new RegExp(
  `^(?:${CONTACT_PURPOSE_TAGS.join('|')}|feature:${SLUG})$`
);
const SOURCE_PATTERN = new RegExp(
  `^(?:${CONTACT_SOURCE_TAGS.join('|')}|agent:${SLUG})$`
);

function normalizeTags(
  values: readonly unknown[] | null | undefined,
  pattern: RegExp
): string[] | null {
  const tags = new Set<string>();
  for (const value of values ?? []) {
    if (typeof value !== 'string') return null;
    const tag = value.trim().toLowerCase();
    if (!pattern.test(tag)) return null;
    tags.add(tag);
  }
  return [...tags].sort((a, b) => a.localeCompare(b));
}

/** Lowercased, deduped, sorted purpose tags, or null when any tag is invalid. */
export function normalizePurposeTags(
  values: readonly unknown[] | null | undefined
): string[] | null {
  return normalizeTags(values, PURPOSE_PATTERN);
}

/** Lowercased, deduped, sorted source tags, or null when any tag is invalid. */
export function normalizeSourceTags(
  values: readonly unknown[] | null | undefined
): string[] | null {
  return normalizeTags(values, SOURCE_PATTERN);
}

export function isContactSegment(value: unknown): value is ContactSegment {
  return (
    typeof value === 'string' &&
    (CONTACT_SEGMENTS as readonly string[]).includes(value)
  );
}

/** Sorted union of two tag sets. */
export function mergeTags(
  a: readonly string[],
  b: readonly string[]
): string[] {
  return [...new Set([...a, ...b])].sort((x, y) => x.localeCompare(y));
}
