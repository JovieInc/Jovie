import { describe, expect, it } from 'vitest';

import { PROVENANCE_CONFIDENCE } from './in-house-contracts';
import { dropUnverifiedDeezerRels, finish } from './in-house-result';

const rel = (url: string) => ({
  provider: 'deezer',
  url,
  provenance: 'musicbrainz_url_rel',
  confidence: PROVENANCE_CONFIDENCE.musicbrainz_url_rel,
});

describe('dropUnverifiedDeezerRels', () => {
  it('drops a url-rel that disagrees with an unreadable Deezer ISRC hit', () => {
    const links = dropUnverifiedDeezerRels([
      {
        provider: 'deezer',
        url: 'https://www.deezer.com/track/43816071',
        provenance: 'deezer_unreadable',
        confidence: PROVENANCE_CONFIDENCE.isrc_exact,
      },
      rel('https://www.deezer.com/track/14993990'),
    ]);

    expect(links).toEqual([]);
  });

  it('keeps a url-rel when Deezer has no ISRC hit to disagree with', () => {
    const kept = rel('https://www.deezer.com/track/14993990');
    expect(dropUnverifiedDeezerRels([kept])).toEqual([kept]);
  });

  it('keeps only the playable ISRC track when the url-rel is a different id', () => {
    const verified = {
      provider: 'deezer',
      url: 'https://www.deezer.com/track/119615552',
      provenance: 'deezer_isrc',
      confidence: PROVENANCE_CONFIDENCE.isrc_exact,
    };
    expect(
      dropUnverifiedDeezerRels([
        verified,
        rel('https://www.deezer.com/track/14993990'),
      ])
    ).toEqual([verified]);
  });
});

describe('finish', () => {
  it('does not publish an unreadable Deezer hold or a disagreeing url-rel', () => {
    const resolved = finish(
      'track',
      'resolved',
      {
        title: 'Somebody That I Used To Know',
        artist: 'Gotye',
        isrc: 'AUZS21100040',
        upc: null,
        mbid: null,
      },
      [
        {
          provider: 'deezer',
          url: 'https://www.deezer.com/track/43816071',
          provenance: 'deezer_unreadable',
          confidence: PROVENANCE_CONFIDENCE.isrc_exact,
        },
        rel('https://www.deezer.com/track/14993990'),
        {
          provider: 'youtube',
          url: 'https://www.youtube.com/watch?v=8UVNT4wvIGY',
          provenance: 'musicbrainz_url_rel',
          confidence: PROVENANCE_CONFIDENCE.musicbrainz_url_rel,
        },
      ]
    );

    expect(resolved.links.map(link => link.provider)).toEqual(['youtube']);
    expect(resolved.provenance).toEqual({ youtube: 'musicbrainz_url_rel' });
  });
});
