import { describe, expect, it } from 'vitest';
import {
  ARTIST_CREDIT_RETRY_MS,
  bylineForLink,
  MAX_SMART_LINK_ARTIST_CREDITS,
  normalizeArtistCredits,
  shouldRefreshArtistCredits,
  spotifyEntityForLink,
  spotifyEntityFromUrl,
} from './artist-credits';

const A = '4Z8W4fKeB5YxbusRsdQVPb';
const B = '1Xyo4u8uXC1ZmMpatF05PJ';

describe('spotifyEntityFromUrl', () => {
  it('reads track, album and artist IDs, including intl paths', () => {
    expect(
      spotifyEntityFromUrl(`https://open.spotify.com/track/${A}?si=x`)
    ).toEqual({ type: 'track', id: A });
    expect(
      spotifyEntityFromUrl(`https://open.spotify.com/intl-de/album/${A}`)
    ).toEqual({ type: 'album', id: A });
    expect(
      spotifyEntityFromUrl(`https://open.spotify.com/artist/${A}`)
    ).toEqual({ type: 'artist', id: A });
  });

  it('rejects other hosts, schemes and malformed IDs', () => {
    expect(
      spotifyEntityFromUrl(`http://open.spotify.com/track/${A}`)
    ).toBeNull();
    expect(
      spotifyEntityFromUrl(`https://evil.example/open.spotify.com/track/${A}`)
    ).toBeNull();
    expect(
      spotifyEntityFromUrl('https://open.spotify.com/track/short')
    ).toBeNull();
    expect(
      spotifyEntityFromUrl(`https://open.spotify.com/playlist/${A}`)
    ).toBeNull();
  });

  it('takes only the spotify provider from a link', () => {
    expect(
      spotifyEntityForLink([
        { key: 'deezer', url: `https://open.spotify.com/track/${B}` },
        { key: 'spotify', url: `https://open.spotify.com/track/${A}` },
      ])
    ).toEqual({ type: 'track', id: A });
    expect(spotifyEntityForLink([])).toBeNull();
  });
});

describe('normalizeArtistCredits', () => {
  it('keeps credit order and drops bad, empty and repeated entries', () => {
    expect(
      normalizeArtistCredits([
        { id: A, name: ' Lead ' },
        { id: 'bad', name: 'Bad' },
        { id: B, name: '' },
        { id: A, name: 'Lead again' },
        { id: B, name: 'Guest' },
      ])
    ).toEqual([
      { name: 'Lead', spotifyId: A },
      { name: 'Guest', spotifyId: B },
    ]);
  });

  it('caps the number of credits', () => {
    const many = Array.from({ length: 20 }, (_, index) => ({
      id: `${'a'.repeat(20)}${String(index).padStart(2, '0')}`,
      name: `Artist ${index}`,
    }));
    expect(normalizeArtistCredits(many)).toHaveLength(
      MAX_SMART_LINK_ARTIST_CREDITS
    );
  });
});

describe('shouldRefreshArtistCredits', () => {
  const now = Date.UTC(2026, 11, 5, 12);
  const recent = new Date(now - 60_000);
  const stale = new Date(now - ARTIST_CREDIT_RETRY_MS);
  const credits = [{ name: 'Lead', spotifyId: A }];

  it('refreshes when credits were never read', () => {
    expect(
      shouldRefreshArtistCredits(
        { artistCredits: null, artistCreditsCheckedAt: null },
        0,
        now
      )
    ).toBe(true);
  });

  it('stops once every credit has a profile', () => {
    expect(
      shouldRefreshArtistCredits(
        { artistCredits: credits, artistCreditsCheckedAt: stale },
        1,
        now
      )
    ).toBe(false);
  });

  it('retries unfinished work only after the retry window', () => {
    expect(
      shouldRefreshArtistCredits(
        { artistCredits: credits, artistCreditsCheckedAt: recent },
        0,
        now
      )
    ).toBe(false);
    expect(
      shouldRefreshArtistCredits(
        { artistCredits: credits, artistCreditsCheckedAt: stale },
        0,
        now
      )
    ).toBe(true);
    expect(
      shouldRefreshArtistCredits(
        { artistCredits: [], artistCreditsCheckedAt: stale },
        0,
        now
      )
    ).toBe(true);
  });
});

describe('bylineForLink', () => {
  it('links credits with a profile and leaves the rest as text', () => {
    expect(
      bylineForLink(
        [
          { name: 'Lead', spotifyId: A },
          { name: 'Guest', spotifyId: B },
        ],
        new Map([[A, 'lead']]),
        'Lead & Guest'
      )
    ).toEqual([
      { name: 'Lead', handle: 'lead' },
      { name: 'Guest', handle: null },
    ]);
  });

  it('never links a name without an exact credit', () => {
    expect(bylineForLink(null, new Map([[A, 'lead']]), 'Lead')).toEqual([
      { name: 'Lead', handle: null },
    ]);
    expect(bylineForLink([], new Map(), '  ')).toEqual([]);
  });
});
