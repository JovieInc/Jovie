import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => {
  const results: unknown[][] = [];
  const calls: { method: string; args: unknown[] }[] = [];
  function chain(): unknown {
    const target = () => undefined;
    return new Proxy(target, {
      get(_t, prop) {
        if (prop === 'then') {
          const value = results.shift() ?? [];
          return (resolve: (v: unknown) => void) => resolve(value);
        }
        return (...args: unknown[]) => {
          calls.push({ method: String(prop), args });
          return chain();
        };
      },
    });
  }
  return { results, calls, chain };
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => fake.chain(),
    selectDistinctOn: () => fake.chain(),
  },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      select: () => fake.chain(),
      insert: (table: unknown) => {
        fake.calls.push({ method: 'insertInto', args: [table] });
        return fake.chain();
      },
    }),
}));

import {
  buildPlacementDrafts,
  importThematicPlacements,
  loadReleaseVideoPlacements,
  PlacementImportError,
  previewThematicPlacementImport,
  summarizeReleasePlacements,
} from './store.server';
import { parseThematicCsv } from './thematic-csv';

const PROFILE = '00000000-0000-4000-8000-000000000001';
const REC_MAY = '00000000-0000-4000-8000-000000000003';
const REC_JUNE = '00000000-0000-4000-8000-000000000004';
const CSV = [
  'Song,ISRC,Video URL,Video Title,Channel,Views,Date Observed',
  'May Fit,USS1Z2400001,https://youtu.be/AAAAAAAAAA1,Run,Creator One,100,2024-03-01',
  'May Fit,USS1Z2400001,https://youtu.be/AAAAAAAAAA1,Run,Creator One,90,2024-02-01',
  'June Run,,https://youtu.be/AAAAAAAAAA1,Run,Creator One,100,2024-03-01',
  'Unknown,,https://youtu.be/AAAAAAAAAA2,Other,Creator Two,5,2024-03-01',
  'Bad,,javascript:alert(1),,,,',
].join('\n');
const MAPPINGS = {
  'isrc:USS1Z2400001': REC_MAY,
  'title:june run|': REC_JUNE,
};

beforeEach(() => {
  fake.results.length = 0;
  fake.calls.length = 0;
});

describe('buildPlacementDrafts', () => {
  it('collapses observations per recording-video and counts unmatched rows', () => {
    const { rows } = parseThematicCsv(CSV);
    const { drafts, unmatchedRowCount } = buildPlacementDrafts(
      rows,
      new Map(Object.entries(MAPPINGS)),
      new Date('2024-03-02T00:00:00Z')
    );
    expect(unmatchedRowCount).toBe(1);
    expect(drafts).toHaveLength(2);
    const may = drafts.find(draft => draft.recordingId === REC_MAY);
    expect(may?.firstObservedAt.toISOString()).toBe('2024-02-01T00:00:00.000Z');
    expect(may?.lastObservedAt.toISOString()).toBe('2024-03-01T00:00:00.000Z');
    expect([...(may?.observations ?? [])]).toEqual([
      ['2024-03-01T00:00:00.000Z', 100],
      ['2024-02-01T00:00:00.000Z', 90],
    ]);
  });

  it('falls back to the import observation date and keeps the last duplicate row', () => {
    const { rows } = parseThematicCsv(
      'Song,Video ID,Views\nMay Fit,AAAAAAAAAA1,7\nMay Fit,AAAAAAAAAA1,9'
    );
    const { drafts } = buildPlacementDrafts(
      rows,
      new Map([['title:may fit|', REC_MAY]]),
      new Date('2024-03-02T00:00:00Z')
    );
    expect([...(drafts[0]?.observations ?? [])]).toEqual([
      ['2024-03-02T00:00:00.000Z', 9],
    ]);
  });
});

describe('summarizeReleasePlacements', () => {
  const view = (id: string, video: string, channel: string | null) => ({
    id,
    platformVideoId: video,
    videoUrl: `https://www.youtube.com/watch?v=${video}`,
    videoTitle: null,
    channelId: null,
    channelName: channel,
    publishedAt: null,
    availability: 'available' as const,
    source: 'thematic',
    lastObservedAt:
      id === 'p2' ? '2024-03-05T00:00:00.000Z' : '2024-03-01T00:00:00.000Z',
    viewCount: null,
    viewCountObservedAt: null,
  });

  it('counts unique videos, channels and repeat channels once per release', () => {
    const summary = summarizeReleasePlacements(
      [
        { recordingId: REC_MAY, title: 'May Fit' },
        { recordingId: REC_JUNE, title: 'June Run' },
        { recordingId: REC_MAY, title: 'May Fit' },
      ],
      [
        {
          recordingId: REC_MAY,
          view: view('p1', 'AAAAAAAAAA1', 'Creator One'),
        },
        {
          recordingId: REC_JUNE,
          view: view('p2', 'AAAAAAAAAA1', 'creator one'),
        },
        { recordingId: REC_JUNE, view: view('p3', 'AAAAAAAAAA2', null) },
      ]
    );
    expect(summary).toMatchObject({
      placementCount: 3,
      uniqueVideoCount: 2,
      uniqueChannelCount: 1,
      repeatChannelCount: 1,
      lastObservedAt: '2024-03-05T00:00:00.000Z',
    });
    expect(summary.recordings.map(r => r.placements.length)).toEqual([1, 2]);
  });
});

describe('previewThematicPlacementImport', () => {
  it('groups rows by song and suggests recordings', async () => {
    fake.results.push([
      { id: REC_JUNE, title: 'June Run', isrc: null },
      { id: REC_MAY, title: 'May Fit', isrc: 'USS1Z2400001' },
    ]);
    const preview = await previewThematicPlacementImport({
      creatorProfileId: PROFILE,
      csvText: CSV,
    });
    expect(preview).toMatchObject({
      totalRowCount: 5,
      placementRowCount: 4,
      uniqueVideoCount: 2,
      rejected: { unsafe_url: 1 },
    });
    expect(
      preview.songs.map(song => [song.songTitle, song.match, song.rowCount])
    ).toEqual([
      ['May Fit', 'isrc', 2],
      ['June Run', 'exact_title', 1],
      ['Unknown', 'none', 1],
    ]);
  });
});

describe('importThematicPlacements', () => {
  const input = (overrides = {}) => ({
    creatorProfileId: PROFILE,
    actorUserId: '00000000-0000-4000-8000-000000000009',
    csvText: CSV,
    observedAt: new Date('2024-03-02T00:00:00Z'),
    mappings: MAPPINGS,
    ...overrides,
  });

  it('writes the import, upserts placements and counts new snapshots', async () => {
    fake.results.push(
      [{ id: REC_MAY }, { id: REC_JUNE }],
      [{ id: 'import-1' }],
      [
        { id: 'pl-may', recordingId: REC_MAY, platformVideoId: 'AAAAAAAAAA1' },
        {
          id: 'pl-june',
          recordingId: REC_JUNE,
          platformVideoId: 'AAAAAAAAAA1',
        },
      ],
      [{ id: 's1' }, { id: 's2' }]
    );
    await expect(importThematicPlacements(input())).resolves.toEqual({
      importId: 'import-1',
      placementCount: 2,
      newSnapshotCount: 2,
      uniqueVideoCount: 1,
      unmatchedRowCount: 1,
      rejectedRowCount: 1,
    });
    const conflict = fake.calls.find(
      call => call.method === 'onConflictDoUpdate'
    );
    expect(conflict).toBeDefined();
    expect(fake.calls.some(call => call.method === 'onConflictDoNothing')).toBe(
      true
    );
  });

  it('rejects a mapping to a recording outside the workspace', async () => {
    fake.results.push([{ id: REC_MAY }]);
    await expect(importThematicPlacements(input())).rejects.toMatchObject({
      code: 'invalid_mapping',
    });
  });

  it('rejects future or invalid observation dates', async () => {
    await expect(
      importThematicPlacements(input({ observedAt: new Date('2999-01-01') }))
    ).rejects.toBeInstanceOf(PlacementImportError);
    await expect(
      importThematicPlacements(input({ observedAt: new Date('nope') }))
    ).rejects.toMatchObject({ code: 'invalid_observed_at' });
  });

  it('refuses an import with no confirmed songs', async () => {
    await expect(
      importThematicPlacements(input({ mappings: {} }))
    ).rejects.toMatchObject({
      code: 'empty',
    });
  });

  it('fails closed when an upsert loses a placement', async () => {
    fake.results.push(
      [{ id: REC_MAY }, { id: REC_JUNE }],
      [{ id: 'import-1' }],
      []
    );
    await expect(importThematicPlacements(input())).rejects.toThrow(
      'Placement upsert lost a row'
    );
  });
});

describe('loadReleaseVideoPlacements', () => {
  it('returns null when the release is not in the workspace', async () => {
    fake.results.push([]);
    await expect(
      loadReleaseVideoPlacements({ creatorProfileId: PROFILE, releaseId: 'r' })
    ).resolves.toBeNull();
  });

  it('attaches the latest snapshot to each placement', async () => {
    const observed = new Date('2024-03-01T00:00:00Z');
    fake.results.push(
      [{ recordingId: REC_MAY, title: 'May Fit' }],
      [
        {
          id: 'pl-1',
          recordingId: REC_MAY,
          platformVideoId: 'AAAAAAAAAA1',
          videoUrl: 'https://www.youtube.com/watch?v=AAAAAAAAAA1',
          videoTitle: 'Run',
          channelId: null,
          channelName: 'Creator One',
          publishedAt: null,
          availability: 'unavailable',
          source: 'thematic',
          lastObservedAt: observed,
        },
      ],
      [{ placementId: 'pl-1', viewCount: 100, observedAt: observed }]
    );
    const view = await loadReleaseVideoPlacements({
      creatorProfileId: PROFILE,
      releaseId: 'r',
    });
    expect(view?.recordings[0]?.placements[0]).toMatchObject({
      availability: 'unavailable',
      viewCount: 100,
      viewCountObservedAt: '2024-03-01T00:00:00.000Z',
    });
  });
});
