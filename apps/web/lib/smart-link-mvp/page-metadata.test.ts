import { describe, expect, it } from 'vitest';
import { jovieLinkMetadata } from './page-metadata';

describe('jovieLinkMetadata', () => {
  it('builds non-indexable Open Graph fields for an unclaimed link', () => {
    const metadata = jovieLinkMetadata({
      title: 'Creep',
      artistName: 'Radiohead',
      artworkUrl: 'https://cdn.example/creep.jpg',
      pageUrl: 'https://jov.ie/l/abcd2345',
    });
    expect(metadata.title).toBe('Creep — Radiohead');
    expect(metadata.description).toBe('Listen to Creep by Radiohead.');
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.alternates).toEqual({
      canonical: 'https://jov.ie/l/abcd2345',
    });
    expect(metadata.openGraph?.url).toBe('https://jov.ie/l/abcd2345');
  });

  it('drops non-https artwork', () => {
    const metadata = jovieLinkMetadata({
      title: null,
      artistName: null,
      artworkUrl: 'http://insecure.example/art.jpg',
      pageUrl: 'https://jov.ie/l/abcd2345',
    });
    expect(metadata.openGraph?.images).toBeUndefined();
    expect((metadata.twitter as { card?: string } | undefined)?.card).toBe(
      'summary'
    );
  });
});
