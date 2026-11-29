import { describe, expect, it } from 'vitest';
import { getMonogramInitials, getMonogramTone } from './initials';

const NAMES = [
  'Ada Lovelace',
  'Grace Hopper',
  'Nina Simone',
  'Prince',
  'Björk',
  'Sade Adu',
  'Tim',
  'Kaytranada',
];

describe('audience monogram fills', () => {
  it('only ever fills an avatar with a neutral surface', () => {
    for (const name of NAMES) {
      const tone = getMonogramTone(name);
      expect(tone).toMatch(/^bg-surface-[0-3] text-(primary|secondary)-token$/);
      expect(tone).not.toMatch(/indigo|violet|blue|teal|accent/);
    }
  });

  it('keeps the same fill for the same name and falls back for blanks', () => {
    expect(getMonogramTone('Nina Simone')).toBe(getMonogramTone('Nina Simone'));
    expect(getMonogramTone('   ')).toBe('bg-surface-2 text-primary-token');
    expect(getMonogramTone(null)).toBe('bg-surface-2 text-primary-token');
  });

  it('builds initials from the display name', () => {
    expect(getMonogramInitials('Ada Lovelace')).toBe('AL');
    expect(getMonogramInitials(null)).toBe('?');
  });
});
