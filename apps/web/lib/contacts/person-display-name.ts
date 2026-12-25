import { normalizeHandle } from './lifecycle';
import { realValueOrUndefined } from './placeholder';

function identityText(value: string | null) {
  const text = realValueOrUndefined(value);
  return text && !/^[–—]+$/.test(text) ? text : null;
}

// Waitlist entries store a social profile URL in the handle field.
export function formatHandleForDisplay(raw: string | null) {
  let candidate = raw?.trim();
  if (candidate && /^https?:\/\//i.test(candidate)) {
    candidate = URL.parse(candidate)
      ?.pathname.split('/')
      .filter(Boolean)
      .at(-1);
  }
  const handle = identityText(normalizeHandle(candidate));
  return handle ? `@${handle}` : null;
}

export function personDisplayName(person: {
  displayName: string | null;
  handle: string | null;
  email: string | null;
}) {
  return (
    identityText(person.displayName) ??
    formatHandleForDisplay(person.handle) ??
    identityText(person.email) ??
    'Unknown contact'
  );
}
