import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { mockExecute, mockLimit } = vi.hoisted(() => ({
  mockExecute: vi.fn((fn: () => Promise<unknown>) => fn()),
  mockLimit: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({
  musicBrainzLookupLimiter: { limit: mockLimit },
}));

vi.mock('@/lib/dsp-enrichment/circuit-breakers', () => ({
  musicBrainzCircuitBreaker: {
    execute: mockExecute,
    getState: vi.fn(() => 'CLOSED'),
    getStats: vi.fn(() => ({ state: 'CLOSED' })),
  },
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn() },
}));

import { lookupMusicBrainzRecordingUrlRels } from './musicbrainz';
import { selectMusicBrainzRecording } from './musicbrainz-isrc';

const PARADISE = [
  {
    id: 'fc1d88d9-8ed1-46f5-bf12-2e2374230204',
    title: 'Paradise',
    'artist-credit': [
      {
        name: 'Coldplay',
        artist: { id: 'cc197bad-dc9c-440d-a5b5-d52ba2e14234' },
      },
    ],
  },
  {
    id: '574eafc0-6909-4278-94fa-083ea5aefc61',
    title: 'Paradise',
    length: 240000,
    'artist-credit': [
      {
        name: 'Coldplay',
        artist: { id: 'cc197bad-dc9c-440d-a5b5-d52ba2e14234' },
      },
    ],
    releases: [{ id: 'release-1' }],
  },
];

describe('MusicBrainz ISRC recording selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLimit.mockResolvedValue({
      success: true,
      limit: 1,
      remaining: 1,
      reset: new Date(),
    });
    vi.stubGlobal('fetch', vi.fn());
  });

  it('picks the same recording when MusicBrainz reverses the ISRC body', async () => {
    const chosen = selectMusicBrainzRecording(PARADISE);
    expect(selectMusicBrainzRecording([...PARADISE].reverse())?.id).toBe(
      chosen?.id
    );
    expect(chosen?.id).toBe('574eafc0-6909-4278-94fa-083ea5aefc61');

    const strong = {
      ...PARADISE[1],
      relations: [
        { type: 'streaming', url: { resource: 'https://tidal.com/strong' } },
      ],
    };
    const weak = {
      ...PARADISE[0],
      relations: [
        { type: 'streaming', url: { resource: 'https://tidal.com/weak' } },
      ],
    };
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ recordings: [weak, strong].reverse() })
    );
    await expect(
      lookupMusicBrainzRecordingUrlRels('GBAYE1101143')
    ).resolves.toEqual(strong.relations);
    const requested = String(vi.mocked(fetch).mock.calls[0]?.[0]);
    expect(requested).toContain('/isrc/GBAYE1101143');
    expect(requested).toContain('inc=url-rels');
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
  });

  it('breaks an equal-strength tie on MBID, and skips a recording with no id', () => {
    const tied = [
      { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', title: 'Same' },
      { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', title: 'Same' },
      { title: 'No id' },
    ];
    expect(selectMusicBrainzRecording(tied)?.id).toBe(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    );
    expect(selectMusicBrainzRecording([])).toBeUndefined();
    expect(selectMusicBrainzRecording([{ title: 'No id' }])).toBeUndefined();
  });
});
