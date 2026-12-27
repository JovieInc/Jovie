import { describe, expect, it } from 'vitest';
import {
  buildProfileAccentCssVars,
  mergeProfileTheme,
  normalizeProfileAccentHex,
  PROFILE_ACCENT_ION_FALLBACK,
  readProfileAccentTheme,
} from '@/lib/profile/profile-theme';
import { getContrastTextOnBrand } from '@/lib/utils/color';

describe('profile theme helpers', () => {
  it('reads a valid stored profile accent', () => {
    expect(
      readProfileAccentTheme({
        profileAccent: {
          version: 1,
          primaryHex: '#d3834e',
          sourceUrl: 'https://example.com/avatar.jpg',
          generatedAt: '2026-04-24T00:00:00.000Z',
        },
      })
    ).toEqual({
      version: 1,
      primaryHex: '#d3834e',
      sourceUrl: 'https://example.com/avatar.jpg',
      generatedAt: '2026-04-24T00:00:00.000Z',
    });
  });

  it('rejects unsupported profile accent versions', () => {
    expect(
      readProfileAccentTheme({
        profileAccent: {
          version: 2,
          primaryHex: '#d3834e',
          sourceUrl: 'https://example.com/avatar.jpg',
        },
      })
    ).toBeNull();
  });

  it('preserves existing accent data when merging a theme mode change', () => {
    expect(
      mergeProfileTheme(
        {
          profileAccent: {
            version: 1,
            primaryHex: '#d3834e',
            sourceUrl: 'https://example.com/avatar.jpg',
          },
        },
        { mode: 'dark' }
      )
    ).toEqual({
      mode: 'dark',
      profileAccent: {
        version: 1,
        primaryHex: '#d3834e',
        sourceUrl: 'https://example.com/avatar.jpg',
      },
    });
  });

  it('does not preserve malformed profile accent updates', () => {
    expect(
      mergeProfileTheme(
        {
          profileAccent: {
            version: 1,
            primaryHex: '#d3834e',
            sourceUrl: 'https://example.com/avatar.jpg',
          },
        },
        {
          profileAccent: {
            version: 2,
            primaryHex: '#invalid',
            sourceUrl: '',
          } as never,
        }
      )
    ).toEqual({
      profileAccent: {
        version: 1,
        primaryHex: '#d3834e',
        sourceUrl: 'https://example.com/avatar.jpg',
      },
    });

    expect(
      mergeProfileTheme(null, {
        profileAccent: {
          version: 2,
          primaryHex: '#invalid',
          sourceUrl: '',
        } as never,
      })
    ).toEqual({});
  });

  it.each(['#d3834e', '#2468cb', '#888888'])(
    'keeps stored accent %s out of the control palette',
    primaryHex => {
      const vars = buildProfileAccentCssVars({
        version: 1,
        primaryHex,
        sourceUrl: 'https://example.com/avatar.jpg',
      });
      expect(vars).toEqual({});
      expect(vars).toEqual(buildProfileAccentCssVars(null));
    }
  );

  it('keeps the fallback for invalid stored colors', () => {
    expect(normalizeProfileAccentHex('not-a-color')).toBe(
      PROFILE_ACCENT_ION_FALLBACK
    );
  });

  it('keeps AA contrast for non-profile brand colors', () => {
    expect(getContrastTextOnBrand(normalizeProfileAccentHex('#cf824c'))).toBe(
      '#0f172a'
    );
    expect(getContrastTextOnBrand(normalizeProfileAccentHex('#888888'))).toBe(
      '#000000'
    );
  });
});
