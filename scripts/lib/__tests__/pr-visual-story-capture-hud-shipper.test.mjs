import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-review.mjs';

describe('HUD shipper panel visual routing', () => {
  it('routes shipper panel backends to the partial GitHub limits story', () => {
    const files = [
      'lib/hud/github-rate-limits.ts',
      'lib/api-client/ledger-bridge.ts',
      'lib/api-client/server.ts',
    ].map(file => `apps/web/${file}`);
    const routing = routeChangedFiles(files);
    expect(routing.routes).toEqual([
      '/iframe.html?id=features-admin-hud-hudshipperpanels--partial&viewMode=story',
    ]);
    expect(routing.missingCoverage).toBeUndefined();
  });
});
