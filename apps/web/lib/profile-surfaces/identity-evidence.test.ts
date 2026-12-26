// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { identityEvidenceFor } from './identity-evidence';

const channel = {
  platform: 'youtube',
  handle: '@IndigoKites',
  url: 'https://youtube.com/@IndigoKites',
};
const page = {
  url: 'https://instagram.com/indigokites',
  displayName: 'Indigo Kites',
  qualificationStatus: 'suggested',
};
const link = {
  platform: 'instagram',
  url: 'https://instagram.com/other',
  sourcePlatform: 'youtube',
  isActive: false,
  state: 'suggested',
  evidence: { signals: ['youtube_about_link', 'youtube_official_artist'] },
};
describe('identity evidence', () => {
  it('matches a username across channels, never an artist name or a resource path', () => {
    const explain = identityEvidenceFor([channel], [], 'Indigo Kites');
    expect(explain(page, undefined)).toEqual({
      settled: true,
      reason: '@indigokites matches your connected YouTube account.',
    });
    for (const url of [
      'https://example.org/indigokites',
      'https://youtube.com/channel/indigokites',
      link.url,
    ]) {
      expect(explain({ ...page, url }, undefined)).toMatchObject({
        settled: false,
        reason: expect.stringContaining('name matches'),
      });
    }
  });
  it('requires the artist’s own official channel and exact linked destination', () => {
    const candidate = { ...page, url: link.url };
    expect(
      identityEvidenceFor([channel], [link], null)(candidate, undefined).settled
    ).toBe(true);
    expect(
      identityEvidenceFor([], [link], null)(candidate, undefined).settled
    ).toBe(false);
    expect(
      identityEvidenceFor(
        [channel],
        [{ ...link, state: 'rejected' }],
        null
      )(candidate, undefined).settled
    ).toBe(false);
    expect(
      identityEvidenceFor(
        [channel],
        [link],
        null
      )({ ...candidate, url: link.url + '2' }, undefined).reason
    ).toBeNull();
  });
  it.each(['conflicting', 'rejected'])(
    'preserves an explicit %s state',
    qualificationStatus => {
      expect(
        identityEvidenceFor(
          [channel],
          [],
          null
        )({ ...page, qualificationStatus }, undefined).settled
      ).toBe(false);
    }
  );
});
