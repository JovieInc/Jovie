import { describe, expect, it } from 'vitest';
import { matchPlacementSong, parseSongTitle } from './match';

const recordings = [
  { id: 'r-may', title: 'May Fit', isrc: 'USS1Z2400001' },
  { id: 'r-may-remix', title: 'May Fit (Night Remix)', isrc: null },
  { id: 'r-june', title: 'June Run (feat. Guest)', isrc: null },
];

describe('parseSongTitle', () => {
  it('separates editions from features and base title', () => {
    expect(parseSongTitle('May Fit (Night Remix)')).toEqual({
      base: 'may fit',
      edition: 'night remix',
    });
    expect(parseSongTitle('June Run (feat. Guest)')).toEqual({
      base: 'june run',
      edition: '',
    });
    expect(parseSongTitle('May Fit - Live')).toEqual({
      base: 'may fit',
      edition: 'live',
    });
  });
});

describe('matchPlacementSong', () => {
  it('suggests an ISRC match', () => {
    expect(
      matchPlacementSong(
        { title: 'Anything', isrc: 'USS1Z2400001' },
        recordings
      )
    ).toMatchObject({ kind: 'isrc', suggestedRecordingId: 'r-may' });
  });

  it('suggests an exact title with the same edition for confirmation', () => {
    expect(
      matchPlacementSong({ title: 'June Run', isrc: null }, recordings)
    ).toMatchObject({ kind: 'exact_title', suggestedRecordingId: 'r-june' });
  });

  it('never preselects a different edition', () => {
    expect(
      matchPlacementSong({ title: 'May Fit (Sped Up)', isrc: null }, recordings)
    ).toEqual({
      kind: 'ambiguous',
      suggestedRecordingId: null,
      candidateRecordingIds: ['r-may', 'r-may-remix'],
    });
  });

  it('does not fall back to title when the provider ISRC is unknown', () => {
    expect(
      matchPlacementSong({ title: 'May Fit', isrc: 'GBXXX2400009' }, recordings)
    ).toMatchObject({ kind: 'ambiguous', suggestedRecordingId: null });
  });

  it('leaves unknown titles unmatched', () => {
    expect(
      matchPlacementSong({ title: 'Unknown Song', isrc: null }, recordings)
    ).toEqual({
      kind: 'none',
      suggestedRecordingId: null,
      candidateRecordingIds: [],
    });
  });
});
