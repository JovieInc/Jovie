import type { BookStoreKey } from '@/lib/book-discovery/types';

/**
 * Store names and the glyph each store row shows. Glyphs name the format a
 * store sells (print, reading app, audio) in one monochrome family rather
 * than mixing third-party brand marks.
 */
export const BOOK_STORE_CONFIG: Record<
  BookStoreKey,
  {
    readonly label: string;
    readonly glyph: 'print' | 'reader' | 'audio' | 'shelf';
  }
> = {
  amazon: { label: 'Amazon', glyph: 'print' },
  kindle: { label: 'Kindle', glyph: 'reader' },
  audible: { label: 'Audible', glyph: 'audio' },
  apple_books: { label: 'Apple Books', glyph: 'reader' },
  bookshop: { label: 'Bookshop', glyph: 'print' },
  barnes_noble: { label: 'Barnes & Noble', glyph: 'print' },
  google_play_books: { label: 'Google Play Books', glyph: 'reader' },
  goodreads: { label: 'Goodreads', glyph: 'shelf' },
};

const FORMAT_LABELS = {
  print: 'Hardcover',
  ebook: 'Ebook',
  audiobook: 'Audiobook',
} as const;

export function bookFormatLabel(format: keyof typeof FORMAT_LABELS): string {
  return FORMAT_LABELS[format];
}

/** Store the fan picked last time, remembered across book pages. */
export const BOOK_STORE_COOKIE = 'jovie_book_store';
