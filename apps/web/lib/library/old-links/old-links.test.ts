import { describe, expect, it } from 'vitest';
import { matchOldLink, parseOldLinkCsv } from './old-links';

const release = (
  id: string,
  title: string,
  extra: { upc?: string; isrcs?: string[] } = {}
) => ({
  id,
  title,
  upc: extra.upc ?? null,
  isrcs: extra.isrcs ?? [],
  jovieUrl: `https://jov.ie/synthetic/${id}`,
});
const CATALOG = [
  release('night', 'Night Drive', {
    upc: '0123456789012',
    isrcs: ['USS1Z2000001'],
  }),
  release('night-remix', 'Night Drive (Dawn Remix)'),
  release('album', 'First Album', { isrcs: ['USS1Z2000001', 'USS1Z2000002'] }),
  release('glow-1', 'Glow'),
  release('glow-2', 'Glow'),
  release('tide', 'Tide', { isrcs: ['USS1Z2000009'] }),
];
const ARTIST = ['Synthetic Artist', 'synthetic'];

function match(row: string, header = 'Title,Artist,Link,UPC,ISRC') {
  const [link] = parseOldLinkCsv(`${header}\n${row}`).links;
  if (!link) throw new Error('link was rejected');
  return matchOldLink(link, CATALOG, ARTIST);
}

describe('parseOldLinkCsv', () => {
  it('cleans web links, drops repeats and refuses unsafe ones', () => {
    const file = parseOldLinkCsv(
      [
        'Title,Short Link',
        'Glow,ffm.example.test/glow?token=secret#x',
        'Glow,https://ffm.example.test/glow/',
        'Bad,javascript:alert(1)',
        'Bad,https://someone@ffm.example.test/x',
        'Empty,',
      ].join('\n')
    );
    expect(file.links.map(link => link.url)).toEqual([
      'https://ffm.example.test/glow',
    ]);
    expect(file.duplicateRowCount).toBe(1);
    expect(file.rejected).toEqual([
      { line: 4, reason: 'unsafe_link' },
      { line: 5, reason: 'unsafe_link' },
      { line: 6, reason: 'missing_link' },
    ]);
  });

  it('needs a link column', () => {
    expect(() => parseOldLinkCsv('Title\nGlow')).toThrow(
      'No link column found'
    );
  });
});

describe('matchOldLink', () => {
  it('trusts a release code over a different title', () => {
    expect(match('Old Name,,https://ffm.example.test/a,123456789012,')).toEqual(
      expect.objectContaining({
        kind: 'upc',
        jovieUrl: 'https://jov.ie/synthetic/night',
      })
    );
    expect(
      match('Anything,,https://ffm.example.test/a,,US-S1Z-20-00009')
    ).toEqual(expect.objectContaining({ kind: 'isrc', releaseId: 'tide' }));
  });

  it('uses the title to choose between a single and its album', () => {
    expect(
      match('Night Drive,,https://ffm.example.test/a,,USS1Z2000001')
    ).toMatchObject({ kind: 'exact_title', releaseId: 'night' });
    expect(match(',,https://ffm.example.test/a,,USS1Z2000001')).toMatchObject({
      kind: 'ambiguous',
      releaseId: null,
      candidateReleaseIds: ['night', 'album'],
    });
  });

  it('matches one exact title and keeps editions apart', () => {
    expect(
      match('night drive,Synthetic Artist & Guest,https://ffm.example.test/a')
    ).toMatchObject({ kind: 'exact_title', releaseId: 'night' });
    expect(
      match('Night Drive (Live),,https://ffm.example.test/a')
    ).toMatchObject({ kind: 'ambiguous', jovieUrl: null });
  });

  it('accepts a title when Jovie has no code on file to disagree', () => {
    expect(
      match(
        'Night Drive (Dawn Remix),,https://ffm.example.test/a,999999999999,'
      )
    ).toMatchObject({ kind: 'exact_title', releaseId: 'night-remix' });
  });

  it('never picks for the artist when it is not sure', () => {
    expect(match('Glow,,https://ffm.example.test/a')).toMatchObject({
      kind: 'ambiguous',
      candidateReleaseIds: ['glow-1', 'glow-2'],
      jovieUrl: null,
    });
    expect(match('Tide,Someone Else,https://ffm.example.test/a')).toMatchObject(
      { kind: 'other_artist', jovieUrl: null }
    );
    expect(
      match('Tide,,https://ffm.example.test/a,,USS1Z9900001')
    ).toMatchObject({ kind: 'ambiguous', jovieUrl: null });
    expect(
      match('Night Drive,,https://ffm.example.test/a,999999999999,')
    ).toMatchObject({ kind: 'ambiguous', jovieUrl: null });
    expect(match('Unknown,,https://ffm.example.test/a')).toMatchObject({
      kind: 'none',
    });
    expect(match(',,https://ffm.example.test/a')).toMatchObject({
      kind: 'none',
    });
  });
});
