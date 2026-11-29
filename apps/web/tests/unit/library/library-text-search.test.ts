import { describe, expect, it } from 'vitest';
import {
  createLibrarySearchPredicate,
  LIBRARY_SEARCH_MAX_LENGTH,
  normalizeLibrarySearchQuery,
} from '@/app/app/(shell)/library/library-text-search';
import { buildAsset } from './library-surface-fixtures';

describe('createLibrarySearchPredicate', () => {
  const takeMeOver = buildAsset();
  const beyonce = buildAsset({
    id: 'release-2',
    title: 'Halo (Remix)',
    artist: 'Beyoncé',
    upc: null,
    primaryIsrc: 'US-SM1-08-12345',
    genres: ['R&B'],
    label: null,
  });

  it('matches everything for an empty or blank query', () => {
    expect(createLibrarySearchPredicate('')(takeMeOver)).toBe(true);
    expect(createLibrarySearchPredicate('   ')(beyonce)).toBe(true);
  });

  it('matches title and artist, ignoring case', () => {
    expect(createLibrarySearchPredicate('take me')(takeMeOver)).toBe(true);
    expect(createLibrarySearchPredicate('TIM WHITE')(takeMeOver)).toBe(true);
    expect(createLibrarySearchPredicate('halo')(takeMeOver)).toBe(false);
  });

  it('requires every term to match some field', () => {
    expect(createLibrarySearchPredicate('tim progressive')(takeMeOver)).toBe(
      true
    );
    expect(createLibrarySearchPredicate('tim halo')(takeMeOver)).toBe(false);
  });

  it('ignores diacritics', () => {
    expect(createLibrarySearchPredicate('beyonce')(beyonce)).toBe(true);
  });

  it('matches codes with or without separators', () => {
    expect(createLibrarySearchPredicate('123456789012')(takeMeOver)).toBe(true);
    expect(createLibrarySearchPredicate('US-SM1-08-12345')(beyonce)).toBe(true);
    expect(createLibrarySearchPredicate('ussm10812345')(beyonce)).toBe(true);
  });

  it('matches release type, label and genre', () => {
    expect(createLibrarySearchPredicate('single')(takeMeOver)).toBe(true);
    expect(createLibrarySearchPredicate('jovie')(takeMeOver)).toBe(true);
    expect(createLibrarySearchPredicate('r&b')(beyonce)).toBe(true);
  });
});

describe('normalizeLibrarySearchQuery', () => {
  it('returns an empty string for a missing param', () => {
    expect(normalizeLibrarySearchQuery(null)).toBe('');
  });

  it('caps the query length', () => {
    expect(
      normalizeLibrarySearchQuery('a'.repeat(LIBRARY_SEARCH_MAX_LENGTH + 40))
    ).toHaveLength(LIBRARY_SEARCH_MAX_LENGTH);
  });
});
