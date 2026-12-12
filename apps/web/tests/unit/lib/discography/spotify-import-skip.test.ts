import { describe, expect, it } from 'vitest';
import type { SpotifyImportResult } from '@/lib/discography/spotify-import';
import { settleSpotifyImportSuccess } from '@/lib/discography/spotify-import-skip';

function result(patch: Partial<SpotifyImportResult>): SpotifyImportResult {
  return {
    success: false,
    imported: 0,
    updated: 0,
    failed: 0,
    total: 0,
    sharedAlbums: 0,
    inFlightAlbums: 0,
    releases: [],
    errors: [],
    ...patch,
  };
}

describe('settleSpotifyImportSuccess', () => {
  it('fails an all-shared catalog with a named residue error', () => {
    const value = result({ total: 2, sharedAlbums: 2 });
    expect(settleSpotifyImportSuccess(value)).toBe(false);
    expect(value.errors[0]).toContain('Skipped all 2 release(s)');
    expect(value.errors[0]).toContain('already on Jovie under another profile');
  });

  it('fails an all-in-flight catalog', () => {
    const value = result({ total: 2, inFlightAlbums: 2 });
    expect(settleSpotifyImportSuccess(value)).toBe(false);
    expect(value.errors[0]).toContain('another import is in flight');
  });

  it('stays successful when one album imports or the catalog is empty', () => {
    expect(
      settleSpotifyImportSuccess(
        result({ total: 2, imported: 1, sharedAlbums: 1 })
      )
    ).toBe(true);
    expect(settleSpotifyImportSuccess(result({ total: 0 }))).toBe(true);
  });
});
