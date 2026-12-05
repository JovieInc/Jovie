import type { PresenceIdentitySubject } from './presence-identity';

// "/artist" on a DSP provider is a resource route ("/artist?id=…"), never
// a username; on username-rooted social platforms it IS one. Suppression
// therefore applies only to DSP-kind subjects.
const GENERIC_DSP_PATH_SEGMENTS = new Set([
  'artist',
  'artists',
  'profile',
  'user',
]);

export function getPresenceHandle(
  subject: Pick<PresenceIdentitySubject, 'kind' | 'handle' | 'url'>
): string | null {
  const handle = subject.handle?.trim() ?? '';
  // JOV-7140: a stored DSP "handle" that is only a route word ("artist",
  // "@artist") was scraped from a /artist?id=… URL. It is never a username.
  if (
    handle &&
    subject.kind !== 'social' &&
    subject.kind !== 'jovie' &&
    GENERIC_DSP_PATH_SEGMENTS.has(handle.replace(/^@/, '').toLowerCase())
  ) {
    return null;
  }
  if (handle) {
    if (handle.includes(' ') || handle.includes('@') || handle.includes('.')) {
      return handle;
    }
    if (subject.kind === 'social' || subject.kind === 'jovie') {
      return `@${handle.replace(/^@/, '')}`;
    }
    return handle;
  }

  try {
    const url = new URL(subject.url);
    const segments = url.pathname.split('/').filter(Boolean);
    const atSegment = segments.find(segment => segment.startsWith('@'));
    if (atSegment) return decodeURIComponent(atSegment);
    if (segments.length === 1) {
      const value = decodeURIComponent(segments[0] ?? '').replace(/^@/, '');
      const genericDsp =
        subject.kind === 'dsp' &&
        GENERIC_DSP_PATH_SEGMENTS.has(value.toLowerCase());
      if (value && !genericDsp) return `@${value}`;
    }
  } catch {
    return handle || null;
  }
  return null;
}
