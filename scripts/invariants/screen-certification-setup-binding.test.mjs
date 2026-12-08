import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  classifyScreenPath,
  SCREEN_PROOF_ROUTES,
  SCREEN_REGISTRY,
} from './screen-certification.mjs';

describe('screen-certification setup binding', () => {
  it('binds the in-shell setup canvas to its rendered proof route', () => {
    assert.equal(SCREEN_PROOF_ROUTES['web.setup'], '/app/setup');
    const sources = [
      'apps/web/app/app/(shell)/setup/page.tsx',
      'apps/web/app/app/(shell)/setup/SetupShellCanvas.tsx',
    ];
    const screen = SCREEN_REGISTRY.find(entry => entry.id === 'web.setup');
    assert.deepEqual(screen?.sources, sources);
    for (const source of sources) {
      assert.equal(classifyScreenPath(source).kind, 'registered');
    }
  });
});
