import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils';

const WEB_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);
const THEME_FILES = [
  'styles/tailwind-foundation.css',
  'styles/design-system.css',
];
const TEXT_SIZE_TOKEN = /^\s*--text-([a-z0-9]+)\s*:/gm;

function themeTextSizes(): string[] {
  const sizes = new Set<string>();
  for (const file of THEME_FILES) {
    const css = readFileSync(path.join(WEB_ROOT, file), 'utf8');
    for (const match of css.matchAll(TEXT_SIZE_TOKEN)) sizes.add(match[1]);
  }
  return [...sizes].sort();
}

const sizes = themeTextSizes();

describe('cn keeps every theme text size (JOV-17923)', () => {
  it('finds the custom size tokens in the theme', () => {
    expect(sizes).toEqual(
      expect.arrayContaining(['3xs', '2xs', 'app', 'mid', 'display'])
    );
  });

  it.each(sizes)('keeps text-%s beside a text colour', size => {
    expect(cn(`text-${size} text-primary-token`)).toBe(
      `text-${size} text-primary-token`
    );
    expect(cn(`text-${size}`, 'font-caption text-secondary-token')).toBe(
      `text-${size} font-caption text-secondary-token`
    );
  });

  it.each(sizes)('treats text-%s as a size that later sizes replace', size => {
    expect(cn(`text-${size}`, 'text-sm')).toBe('text-sm');
    expect(cn('text-sm', `text-${size}`)).toBe(`text-${size}`);
  });
});
