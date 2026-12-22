import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BRIEF_DIR, MANIFEST } from './pen-golden-path.mjs';

export const FIXTURE_SURFACES = ['signup-signin', 'checkout'];

export function fixtureRoot() {
  const root = mkdtempSync(join(tmpdir(), 'pen-gp-'));
  mkdirSync(join(root, 'docs/pen-stills/golden-path'), { recursive: true });
  mkdirSync(join(root, BRIEF_DIR), { recursive: true });
  writeFileSync(join(root, BRIEF_DIR, 'request-access.md'), '# Brief\n');
  const frame = (sectionId, penNodeId, route) => ({
    sectionId,
    penNodeId,
    fileHash: null,
    stillPath: `docs/pen-stills/golden-path/${sectionId.replace('/', '.')}.png`,
    viewport: 1440,
    mode: 'dark',
    route,
    status: 'active',
  });
  writeFileSync(
    join(root, MANIFEST),
    JSON.stringify({
      schema: 'pen-still-manifest/v1',
      penFile: { name: 'canonical.lib.pen' },
      frames: [
        frame('signup-signin/signin', 'oaz9c', '/signin'),
        frame('signup-signin/request-access', 'pending-no-design', '/waitlist'),
        frame('checkout/pricing', 'hLRZB', '/pricing'),
      ],
    })
  );
  return root;
}
