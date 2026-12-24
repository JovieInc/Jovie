import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const lookupMusicBrainzIsrcId = vi.hoisted(() => vi.fn());
const lookupMusicBrainzIsrcRecording = vi.hoisted(() => vi.fn());

vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  lookupMusicBrainzIsrcId,
  lookupMusicBrainzIsrcRecording,
}));

import { MusicBrainzError } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';

import { lookupIsrcUrlRels } from './isrc-url-rel-source';

describe('lookupIsrcUrlRels', () => {
  const record = vi.fn();

  beforeEach(() => {
    lookupMusicBrainzIsrcId.mockReset();
    lookupMusicBrainzIsrcRecording.mockReset();
    record.mockReset();
  });

  it('returns the recording id and mapped url-rels from one read', async () => {
    lookupMusicBrainzIsrcId.mockResolvedValue(
      '8d5ac86a-bca6-4e10-a915-f6807628a05e'
    );
    lookupMusicBrainzIsrcRecording.mockResolvedValue({
      id: '8d5ac86a-bca6-4e10-a915-f6807628a05e',
      relations: [{ url: { resource: 'https://music.youtube.com/watch?v=1' } }],
    });

    await expect(
      lookupIsrcUrlRels({
        isrc: 'USSM19922508',
        linksFromRelations: relations =>
          (relations ?? []).map(relation => ({
            provider: 'youtube_music',
            url: relation.url?.resource ?? '',
            provenance: 'musicbrainz_url_rel',
            confidence: 0.7,
          })),
        record,
      })
    ).resolves.toEqual({
      mbid: '8d5ac86a-bca6-4e10-a915-f6807628a05e',
      degraded: [],
      links: [
        expect.objectContaining({
          provider: 'youtube_music',
          provenance: 'musicbrainz_url_rel',
        }),
      ],
    });
    expect(record).not.toHaveBeenCalled();
  });

  it('keeps the recording id when the url-rel read times out', async () => {
    const mbid = '8d5ac86a-bca6-4e10-a915-f6807628a05e';
    lookupMusicBrainzIsrcId.mockResolvedValue(mbid);
    lookupMusicBrainzIsrcRecording.mockRejectedValue(
      new MusicBrainzError('Request timeout', undefined, 'TIMEOUT')
    );

    await expect(
      lookupIsrcUrlRels({
        isrc: 'USSM19922508',
        linksFromRelations: () => [],
        record,
      })
    ).resolves.toEqual({
      links: [],
      mbid,
      degraded: [{ source: 'musicbrainz', reason: 'timeout' }],
    });
    expect(record).toHaveBeenCalledWith('musicbrainz', { status: 'timeout' });
  });

  it('names an outage instead of pretending MusicBrainz had no links', async () => {
    lookupMusicBrainzIsrcId.mockRejectedValue(
      new MusicBrainzError('down', 503, 'UPSTREAM')
    );
    lookupMusicBrainzIsrcRecording.mockRejectedValue(
      new MusicBrainzError('down', 503, 'UPSTREAM')
    );

    await expect(
      lookupIsrcUrlRels({
        isrc: 'USSM19922508',
        linksFromRelations: () => [],
        record,
      })
    ).resolves.toEqual({
      links: [],
      mbid: null,
      degraded: [{ source: 'musicbrainz', reason: 'unavailable' }],
    });
    expect(record).toHaveBeenCalledWith('musicbrainz', {
      status: 'upstream_error',
      httpStatus: null,
    });
  });
});
