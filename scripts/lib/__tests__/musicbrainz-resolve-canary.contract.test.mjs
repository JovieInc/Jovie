import { describe, expect, it } from 'vitest';

import { musicBrainzSilentDrop } from '../musicbrainz-resolve-canary.mjs';

const spotify = {
  provider: 'spotify',
  url: 'https://open.spotify.com/track/4bc0TJNIiGEJjFYDwHuOjX',
  provenance: 'spotify_isrc',
  confidence: 0.92,
};

describe('musicbrainz resolve canary', () => {
  it('fails a resolved answer that dropped MusicBrainz without saying so', () => {
    expect(
      musicBrainzSilentDrop({
        status: 'resolved',
        mbid: null,
        links: [
          spotify,
          { ...spotify, provider: 'deezer', provenance: 'deezer_isrc' },
        ],
      })
    ).toBe('musicbrainz-silent-drop');
  });

  it('passes when a url-rel, a recording id, or degraded is present', () => {
    expect(
      musicBrainzSilentDrop({
        status: 'resolved',
        mbid: null,
        links: [{ ...spotify, provenance: 'musicbrainz_url_rel' }],
      })
    ).toBeNull();
    expect(
      musicBrainzSilentDrop({
        status: 'resolved',
        mbid: '8d5ac86a-bca6-4e10-a915-f6807628a05e',
        links: [spotify],
      })
    ).toBeNull();
    expect(
      musicBrainzSilentDrop({
        status: 'resolved',
        mbid: null,
        links: [spotify],
        degraded: [{ source: 'musicbrainz', reason: 'timeout' }],
      })
    ).toBeNull();
    expect(
      musicBrainzSilentDrop({
        status: 'resolved',
        mbid: null,
        links: [spotify],
        degraded: [{ source: 'musicbrainz', reason: 'stale' }],
      })
    ).toBeNull();
  });

  it('ignores a non-resolved answer', () => {
    expect(
      musicBrainzSilentDrop({ status: 'no_match', mbid: null, links: [] })
    ).toBeNull();
  });
});
