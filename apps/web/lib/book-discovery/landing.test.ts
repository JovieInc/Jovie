import { describe, expect, it } from 'vitest';
import { formatBookMetaLine } from '@/components/features/book/BookLandingPage';
import { shortPublisherName } from './landing';

describe('shortPublisherName', () => {
  it('shortens Wiley imprints', () => {
    expect(shortPublisherName('John Wiley & Sons')).toBe('Wiley');
  });

  it('drops corporate suffixes', () => {
    expect(shortPublisherName('Northlight Publishing Group')).toBe(
      'Northlight'
    );
    expect(shortPublisherName('Acme Books, Inc.')).toBe('Acme Books');
  });

  it('keeps null as null', () => {
    expect(shortPublisherName(null)).toBeNull();
  });
});

describe('formatBookMetaLine', () => {
  it('joins publisher, year and formats', () => {
    expect(
      formatBookMetaLine({
        publisher: 'Wiley',
        publishedYear: '2025',
        formats: ['print', 'ebook', 'audiobook'],
      })
    ).toBe('Wiley · 2025 · Hardcover, Ebook, Audiobook');
  });

  it('returns null when nothing is known', () => {
    expect(
      formatBookMetaLine({ publisher: null, publishedYear: null, formats: [] })
    ).toBeNull();
  });
});
