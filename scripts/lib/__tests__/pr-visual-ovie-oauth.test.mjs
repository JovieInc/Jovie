import assert from 'node:assert/strict';
import test from 'node:test';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

test('Ovie OAuth protocol files use source checks and preserve capture for UI routes', () => {
  const backend = [
    'apps/web/app/api/ovie/oauth/authorize/route.ts',
    'apps/web/app/api/ovie/oauth/revoke/route.ts',
    'apps/web/app/api/ovie/oauth/token/route.ts',
    'apps/web/lib/ovie/mcp/oauth-claims.ts',
    'apps/web/lib/ovie/mcp/oauth-grant-store.ts',
    'apps/web/lib/ovie/mcp/oauth-server.ts',
  ];
  assert.equal(routeChangedFiles(backend).shouldReview, false);
  const ui = 'apps/web/lib/ovie/mcp/ConsentDialog.tsx';
  assert.deepEqual(routeChangedFiles([...backend, ui]).missingCoverage, [
    { file: ui, reason: 'unsupported-surface' },
  ]);
});
