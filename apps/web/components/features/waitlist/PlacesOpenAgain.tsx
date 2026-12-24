'use client';

import { useSyncExternalStore } from 'react';

const subscribe = () => () => undefined;

/** The reset is at midnight UTC, so it is often later the same day locally. */
function formatOpening(opensAt: string): string {
  const at = new Date(opensAt);
  const day =
    at.toDateString() === new Date().toDateString() ? 'today' : 'tomorrow';
  const time = at.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${day} at ${time}`;
}

/**
 * Tells an artist held by a full day when to come back, in their own time.
 * The server can't know their time zone, so it names no time.
 */
export function PlacesOpenAgain({ opensAt }: { readonly opensAt: string }) {
  const opening = useSyncExternalStore(
    subscribe,
    () => formatOpening(opensAt),
    () => null
  );
  return opening
    ? `More spots open ${opening}. Come back then and we’ll check again.`
    : 'More spots open every day. Come back and we’ll check again.';
}
