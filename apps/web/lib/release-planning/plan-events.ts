type ReleasePlanEventDetails =
  | { type: 'stream_milestone'; milestoneId: string; streams: number }
  | { type: 'presave_count'; count: number }
  | { type: 'post_published'; postId: string }
  | { type: 'asset_approved'; assetId: string };

export type ReleasePlanEvent = ReleasePlanEventDetails & {
  releaseId: string;
  eventId: string;
  occurredAtMs: number;
};

type ReleasePlanUpdateDetails =
  | { section: 'streams'; entryId: string; streams: number }
  | { section: 'presaves'; entryId: 'total'; count: number }
  | { section: 'posts'; entryId: string; state: 'published' }
  | { section: 'assets'; entryId: string; state: 'approved' };

export type ReleasePlanUpdate = ReleasePlanUpdateDetails & {
  eventId: string;
  occurredAtMs: number;
};

function mapEvent(event: ReleasePlanEvent): ReleasePlanUpdate {
  const source = {
    eventId: event.eventId,
    occurredAtMs: event.occurredAtMs,
  };

  switch (event.type) {
    case 'stream_milestone':
      return {
        ...source,
        section: 'streams',
        entryId: event.milestoneId,
        streams: event.streams,
      };
    case 'presave_count':
      return {
        ...source,
        section: 'presaves',
        entryId: 'total',
        count: event.count,
      };
    case 'post_published':
      return {
        ...source,
        section: 'posts',
        entryId: event.postId,
        state: 'published',
      };
    case 'asset_approved':
      return {
        ...source,
        section: 'assets',
        entryId: event.assetId,
        state: 'approved',
      };
  }
}

/**
 * Maps a release's event batch to the entries an authored revision will change.
 * Use the source occurrence time so delayed deliveries cannot override newer
 * observations in the batch. Event IDs break timestamp ties consistently.
 */
export function collectReleasePlanUpdates(
  releaseId: string,
  events: readonly ReleasePlanEvent[]
): ReleasePlanUpdate[] {
  const updates = new Map<string, ReleasePlanUpdate>();

  for (const event of events) {
    if (event.releaseId !== releaseId) {
      throw new Error('Release plan events must belong to the target release');
    }

    const update = mapEvent(event);
    const key = `${update.section}:${update.entryId}`;
    const previous = updates.get(key);
    if (
      !previous ||
      update.occurredAtMs > previous.occurredAtMs ||
      (update.occurredAtMs === previous.occurredAtMs &&
        update.eventId > previous.eventId)
    ) {
      updates.set(key, update);
    }
  }

  return [...updates.entries()]
    .sort(([left], [right]) => left.localeCompare(right, 'en'))
    .map(([, update]) => update);
}
