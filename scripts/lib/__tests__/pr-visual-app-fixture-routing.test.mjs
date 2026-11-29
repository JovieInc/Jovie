import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

// JOV-5459: the signed-in audit fixes (DE-01, DE-04) change app components the
// secretless capture cannot reach on their real routes. Each must route to a
// render fixture of the actual component, never fail open or closed as an
// unsupported surface.
describe('app render fixture routing', () => {
  it.each([
    [
      'apps/web/components/features/library/library-catalog-columns.tsx',
      '/renders/surfaces/library-catalog',
    ],
    [
      'apps/web/components/features/dashboard/release-tasks/MetadataAgentPanel.tsx',
      '/renders/surfaces/metadata-agent',
    ],
    [
      'apps/web/components/features/connectors/ConnectorCard.tsx',
      '/renders/surfaces/connectors',
    ],
    [
      'apps/web/app/app/(shell)/settings/connectors/ConnectorsClient.tsx',
      '/renders/surfaces/connectors',
    ],
    [
      'apps/web/lib/connectors/availability.server.ts',
      '/renders/surfaces/connectors',
    ],
  ])('captures %s at %s', (file, route) => {
    const routing = routeChangedFiles([file]);
    expect(routing.missingCoverage).toBeUndefined();
    expect(routing.routes).toEqual([route]);
  });

  it('captures every fixture when the shared fixture registry changes', () => {
    expect(
      routeChangedFiles(['apps/web/lib/screen-cert/app-render-surfaces.ts'])
        .routes
    ).toEqual([
      '/renders/surfaces/connectors',
      '/renders/surfaces/library-catalog',
      '/renders/surfaces/metadata-agent',
      '/renders/surfaces/presence-connections',
    ]);
  });

  it('keeps the rest of the library surface unsupported until it has a producer', () => {
    expect(
      routeChangedFiles(['apps/web/app/app/(shell)/library/LibrarySurface.tsx'])
        .missingCoverage
    ).toEqual([
      {
        file: 'apps/web/app/app/(shell)/library/LibrarySurface.tsx',
        reason: 'unsupported-surface',
      },
    ]);
  });
});
