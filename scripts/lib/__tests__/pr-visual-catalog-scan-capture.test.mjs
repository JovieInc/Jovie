import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('Catalog Scan surface', () => {
  it('captures the authenticated page and the completed scan story', () => {
    const path = 'apps/web/app/app/(shell)/dashboard/catalog-scan/';
    const routing = routeChangedFiles(
      [
        'page.tsx',
        'actions.ts',
        'CatalogScanForm.tsx',
        'CatalogScanForm.stories.tsx',
      ].map(file => path + file)
    );
    expect(routing.routes).toEqual([
      '/app/dashboard/catalog-scan',
      '/iframe.html?id=app-catalog-scan--provider-results&viewMode=story',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
  });
});
