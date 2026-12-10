import { normalizeHandle } from '@/lib/contacts/lifecycle';
import { realValueOrUndefined } from '@/lib/contacts/placeholder';

export const UNKNOWN_PERSON_DISPLAY_NAME = 'Unknown contact';

/** Placeholder labels that must never seed avatar initials. */
const ANONYMOUS_PERSON_LABELS = new Set([
  UNKNOWN_PERSON_DISPLAY_NAME,
  '—',
  '-',
  '?',
]);

/**
 * Turn a stored handle or social URL into a readable @label for people tables.
 */
export function formatHandleForDisplay(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let handleCandidate = trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const segments = url.pathname.split('/').filter(Boolean);
      handleCandidate = segments.at(-1) ?? url.hostname;
    } catch {
      handleCandidate = trimmed.replace(/^https?:\/\//i, '');
    }
  }

  const normalized =
    normalizeHandle(handleCandidate) ?? normalizeHandle(trimmed);
  if (!normalized) return null;
  return `@${normalized}`;
}

export function personDisplayName(input: {
  displayName?: string | null;
  email?: string | null;
  handle?: string | null;
}): string {
  const display = realValueOrUndefined(input.displayName);
  if (display) return display;

  const handleLabel = formatHandleForDisplay(input.handle);
  if (handleLabel) return handleLabel;

  const email = realValueOrUndefined(input.email);
  if (email) return email;

  return UNKNOWN_PERSON_DISPLAY_NAME;
}

export function isAnonymousPersonDisplayName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  return ANONYMOUS_PERSON_LABELS.has(trimmed);
}

/**
 * Resolved display name for API/list rows: preserves explicit displayName when
 * present, otherwise materializes handle/email fallbacks onto `displayName`.
 */
export function resolvedContactDisplayName(input: {
  displayName?: string | null;
  email?: string | null;
  handle?: string | null;
}): string | null {
  const explicit = realValueOrUndefined(input.displayName);
  if (explicit) return explicit;
  const resolved = personDisplayName(input);
  return resolved === UNKNOWN_PERSON_DISPLAY_NAME ? null : resolved;
}
