import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('product shot surface route', () => {
  it('captures the artist-profiles page for the product shot reader', () => {
    const result = routeChangedFiles([
      'apps/web/lib/screenshots/product-shots.ts',
    ]);
    expect(result.routes).toContain('/artist-profiles');
    expect(result).not.toHaveProperty('missingCoverage');
  });

  it('captures the artist-profiles page when a reshoot changes the manifest', () => {
    const result = routeChangedFiles([
      'apps/web/lib/screenshots/product-shots.manifest.json',
    ]);
    expect(result.routes).toEqual(['/artist-profiles']);
    expect(result).not.toHaveProperty('missingCoverage');
  });
});
