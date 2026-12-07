import { describe, expect, it } from 'vitest';
import { collectReleasePlanUpdates } from './plan-events';

const source = { releaseId: 'release-a', eventId: 'event-a', occurredAtMs: 1 };

describe('release plan event mapping', () => {
  it('updates the matching entry in each section', () => {
    const updates = collectReleasePlanUpdates(source.releaseId, [
      {
        ...source,
        type: 'stream_milestone',
        milestoneId: '10k',
        streams: 10000,
      },
      { ...source, type: 'presave_count', count: 0 },
      { ...source, type: 'post_published', postId: 'announcement' },
      { ...source, type: 'asset_approved', assetId: 'cover' },
    ]);

    expect(updates).toMatchObject([
      { section: 'assets', entryId: 'cover', state: 'approved' },
      { section: 'posts', entryId: 'announcement', state: 'published' },
      { section: 'presaves', entryId: 'total', count: 0 },
      { section: 'streams', entryId: '10k', streams: 10000 },
    ]);
  });

  it('coalesces repeat deliveries and keeps distinct entries', () => {
    const first = {
      ...source,
      type: 'asset_approved',
      assetId: 'cover',
    } as const;
    const second = { ...first, eventId: 'event-b', assetId: 'trailer' };
    const updates = collectReleasePlanUpdates(source.releaseId, [
      first,
      second,
      first,
    ]);

    expect(updates.map(update => update.entryId)).toEqual(['cover', 'trailer']);
  });

  it('uses the newest observation and gives reordered batches the same result', () => {
    const old = { ...source, type: 'presave_count', count: 40 } as const;
    const newer = { ...old, count: 38, occurredAtMs: 2, eventId: 'event-b' };
    const tie = { ...newer, count: 39, eventId: 'event-c' };
    const events = [newer, tie, old];
    const updates = collectReleasePlanUpdates(source.releaseId, events);

    expect(updates).toEqual([
      {
        section: 'presaves',
        entryId: 'total',
        count: 39,
        occurredAtMs: 2,
        eventId: 'event-c',
      },
    ]);
    expect(
      collectReleasePlanUpdates(source.releaseId, events.reverse())
    ).toEqual(updates);
  });

  it('returns no updates for an empty batch', () => {
    expect(collectReleasePlanUpdates(source.releaseId, [])).toEqual([]);
  });

  it('rejects a batch containing another release', () => {
    expect(() =>
      collectReleasePlanUpdates(source.releaseId, [
        { ...source, releaseId: 'release-b', type: 'presave_count', count: 1 },
      ])
    ).toThrow('Release plan events must belong to the target release');
  });
});
