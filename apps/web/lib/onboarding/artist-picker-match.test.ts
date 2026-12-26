import { describe, expect, it } from 'vitest';
import type { SpotifyArtistResult } from '@/lib/contracts/api';
import {
  assessArtistPickerMatch,
  formatArtistPickerDifferentiator,
  shouldProposeTopArtistMatch,
} from './artist-picker-match';

function artist(
  partial: Partial<SpotifyArtistResult> &
    Pick<SpotifyArtistResult, 'id' | 'name'>
): SpotifyArtistResult {
  return {
    url: `https://open.spotify.com/artist/${partial.id}`,
    popularity: partial.popularity ?? 50,
    followers: partial.followers,
    ...partial,
  };
}

describe('assessArtistPickerMatch', () => {
  it('rejects a different surname even for a high similarity score', () => {
    const result = assessArtistPickerMatch({
      query: 'Nora Vale',
      results: [artist({ id: 'wrong', name: 'Nora Vane' })],
    });
    expect(result.candidates).toEqual([]);
    expect(result.proposal).toBeNull();
  });

  it('keeps partial final words while typing', () => {
    const result = assessArtistPickerMatch({
      query: 'ivo lind',
      results: [artist({ id: 'right', name: 'Ivo Lindqvist' })],
    });
    expect(result.candidates.map(row => row.artist.id)).toEqual(['right']);
  });

  it('proposes a strong unique exact match', () => {
    const results = [
      artist({ id: 'billie', name: 'Billie Eilish', followers: 90_000_000 }),
      artist({
        id: 'lookalike',
        name: "Billie Eilish O'Connell",
        followers: 4_200,
      }),
    ];
    const assessment = assessArtistPickerMatch({
      query: 'Billie Eilish',
      results,
    });
    expect(assessment.decision).toBe('propose');
    expect(assessment.proposal?.id).toBe('billie');
    expect(
      shouldProposeTopArtistMatch({ query: 'Billie Eilish', results })
    ).toBe(true);
  });

  it('forces disambiguation when a lookalike sits on top', () => {
    const results = [
      artist({
        id: 'lookalike',
        name: "Billie Eilish O'Connell",
        followers: 4_200,
      }),
      artist({ id: 'billie', name: 'Billie Eilish', followers: 90_000_000 }),
    ];
    const assessment = assessArtistPickerMatch({
      query: 'Billie Eilish',
      results,
    });
    expect(assessment.decision).toBe('disambiguate');
    expect(assessment.reason).toBe('lookalike_dominance');
    expect(assessment.proposal).toBeNull();
  });

  it('forces disambiguation on a weak-but-close name match', () => {
    const assessment = assessArtistPickerMatch({
      query: 'Nora',
      results: [
        artist({ id: 'other', name: 'Nora Vale Trio', followers: 12_000 }),
      ],
    });
    expect(assessment.decision).toBe('disambiguate');
    expect(assessment.reason).toBe('weak_name');
    expect(assessment.candidates).toHaveLength(1);
  });

  it('forces disambiguation when several close names compete', () => {
    const assessment = assessArtistPickerMatch({
      query: 'Chris',
      results: [
        artist({ id: 'a', name: 'Chris Brown', followers: 50_000_000 }),
        artist({ id: 'b', name: 'Chris Stapleton', followers: 10_000_000 }),
        artist({ id: 'c', name: 'Chris Cornell', followers: 5_000_000 }),
      ],
    });
    expect(assessment.decision).toBe('disambiguate');
    expect(assessment.reason).toBe('competing_matches');
  });

  it('does not re-propose a rejected top id', () => {
    const results = [
      artist({ id: 'wrong', name: 'Billie Eilish', followers: 90_000_000 }),
    ];
    const assessment = assessArtistPickerMatch({
      query: 'Billie Eilish',
      results,
      rejectedIds: ['wrong'],
    });
    expect(assessment.decision).toBe('disambiguate');
    expect(assessment.reason).toBe('rejected_top');
  });

  it('returns empty when there is no query or results', () => {
    expect(assessArtistPickerMatch({ query: '', results: [] }).decision).toBe(
      'empty'
    );
    expect(
      assessArtistPickerMatch({
        query: 'x',
        results: [],
      }).decision
    ).toBe('empty');
  });

  it('hides category / popularity strangers with no name match (ONB-66)', () => {
    const assessment = assessArtistPickerMatch({
      query: 'hip hop',
      results: [
        artist({ id: 'hiphop', name: 'Hip Hop Acadia', followers: 2_000_000 }),
        artist({ id: 'milo', name: 'Milo Fern', followers: 40_000_000 }),
        artist({ id: 'rin', name: 'Rin Calder', followers: 90_000_000 }),
      ],
    });
    expect(assessment.decision).toBe('disambiguate');
    expect(assessment.reason).toBe('weak_name');
    expect(assessment.candidates.map(c => c.artist.id)).toEqual(['hiphop']);
    expect(assessment.candidates[0]?.differentiator).toMatch(/^Similar/);
  });

  it('returns empty-honest when Spotify hits share no name with the query', () => {
    const assessment = assessArtistPickerMatch({
      query: 'Daft Punk',
      results: [
        artist({ id: 'bunny', name: 'Bad Bunny', followers: 80_000_000 }),
        artist({ id: 'x', name: 'Xavier Wulf', followers: 1_200_000 }),
      ],
    });
    expect(assessment.decision).toBe('empty');
    expect(assessment.reason).toBe('no_name_match');
    expect(assessment.candidates).toHaveLength(0);
  });
});

describe('formatArtistPickerDifferentiator', () => {
  it('marks exact name matches', () => {
    expect(
      formatArtistPickerDifferentiator(
        artist({ id: '1', name: 'Billie Eilish', followers: 1_200_000 }),
        'Billie Eilish'
      )
    ).toMatch(/Exact name/);
  });

  it('labels near matches as Similar, not bare followers', () => {
    expect(
      formatArtistPickerDifferentiator(
        artist({
          id: '2',
          name: "Billie Eilish O'Connell",
          followers: 4_200,
        }),
        'Billie Eilish'
      )
    ).toMatch(/^Similar · .+followers/);
  });
});
