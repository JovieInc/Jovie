import type { PersistedToolEvent } from './tool-events';

const SUBJECT_KEY = /(?:id|title|name|url|handle)$/i;

/** Two calls differ in subject when they name a different thing to act on. */
function sameSubject(a: PersistedToolEvent, b: PersistedToolEvent): boolean {
  const later = b.input ?? {};
  return Object.entries(a.input ?? {}).every(
    ([key, value]) =>
      !SUBJECT_KEY.test(key) || later[key] == null || later[key] === value
  );
}

/**
 * Drop a failed call that Jovie has already tried again in the same reply, so
 * the artist sees one outcome and one Try Again, never the same failure twice
 * or a failure above the thing that worked.
 */
export function withoutSupersededFailures<T extends PersistedToolEvent>(
  events: readonly T[]
): T[] {
  return events.filter(
    (event, index) =>
      event.state !== 'failed' ||
      !events
        .slice(index + 1)
        .some(
          later =>
            later.toolName === event.toolName && sameSubject(event, later)
        )
  );
}
