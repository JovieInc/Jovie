import type { AvailabilitySnapshot } from './doors';

/** Client read of a server availability snapshot; absent doors stay hidden. */
export function isDoorAvailable(
  snapshot: AvailabilitySnapshot | null | undefined,
  door: string
): boolean {
  return snapshot?.[door] === true;
}
