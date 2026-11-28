/** What a Get updates invitation may promise: only content the artist has. */
export interface UpdateTopicsAvailability {
  readonly hasShows: boolean;
  /** The desktop rail has no merch source yet, so it omits this. */
  readonly hasMerch?: boolean;
}

/**
 * Subtitle for a Get updates invitation. New music is always promised; shows
 * and merch only when the profile has them (TRU-06: /tim promised merch while
 * it had no shop).
 */
export function describeUpdateTopics({
  hasShows,
  hasMerch = false,
}: UpdateTopicsAvailability): string {
  if (hasShows && hasMerch) return 'New music, shows, and merch.';
  if (hasShows) return 'New music and shows.';
  if (hasMerch) return 'New music and merch.';
  return 'New music.';
}
