import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: {} }));

const {
  merchRightsAttestation,
  merchRightsReleaseTitle,
  merchRightsSourceKey,
} = await import('./rights-check');

describe('merch rights check source identity', () => {
  it('keys catalog titles case- and space-insensitively per source type', () => {
    expect(
      merchRightsSourceKey({
        sourceType: 'song_title',
        sourceText: '  Never  Say a Word ',
        provenanceTitle: 'Never Say A Word',
        rightsStatus: 'owned',
      })
    ).toBe('song_title:never say a word');
    expect(
      merchRightsSourceKey({
        sourceType: 'album_title',
        sourceText: 'Never Say A Word',
        provenanceTitle: 'Never Say A Word',
        rightsStatus: 'owned',
      })
    ).toBe('album_title:never say a word');
  });

  it('keys an artist asset by its id, not its label', () => {
    expect(
      merchRightsSourceKey({
        sourceType: 'library_asset',
        sourceText: 'Tour photo',
        provenanceTitle: 'Tour photo',
        rightsStatus: 'owned',
        assetId: 'asset-1',
      })
    ).toBe('library_asset:asset-1');
  });

  it('names the release in the words the artist confirms', () => {
    const source = {
      sourceType: 'song_title' as const,
      sourceText: 'Take Me Over',
      provenanceTitle: 'Take Me Over',
      rightsStatus: 'owned' as const,
    };
    expect(merchRightsReleaseTitle(source)).toBe('Take Me Over');
    expect(merchRightsAttestation(source)).toBe(
      'I own or control the rights to sell merch made from “Take Me Over”, including its title and any artwork on the design, and I let Jovie print and sell it for me.'
    );
  });
});
