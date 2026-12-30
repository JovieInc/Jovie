import 'server-only';
import { operatingRows } from '@/lib/db/ovie-operating-rows';

const KEY = 'email:release-start';

/** Until the first run in production, nothing that looks back may send. */
export async function releaseStart() {
  const row = (await operatingRows.get(KEY)) as { at?: number } | null;
  return row?.at ?? Infinity;
}

/**
 * The half-hourly job records its first run once, and later runs read it back.
 * Dates fixed in code pass before the release does, so on their own they would
 * send late to people who paid or signed up in between (JOV-18291).
 */
export async function openRelease(now = Date.now()) {
  await operatingRows.setIfAbsent(KEY, { at: now });
  return releaseStart();
}
