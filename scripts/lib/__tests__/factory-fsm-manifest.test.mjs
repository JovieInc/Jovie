import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  checkFsmManifest,
  loadFsmManifest,
  validateFsmStructure,
} from '../factory-fsm-manifest.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('factory fsm manifest', () => {
  it('passes the checked-in registry alignment check', () => {
    assert.deepEqual(checkFsmManifest(repoRoot), []);
  });

  it('requires mandatory receipts on transitions', () => {
    const fsm = loadFsmManifest(repoRoot);
    const shipping = fsm.entities.shipping;
    assert.ok(shipping.transitions.length >= 10);
    for (const edge of shipping.transitions) {
      assert.ok(edge.mandatoryReceipt.length > 0);
    }
  });

  it('rejects terminal stages with outgoing edges', () => {
    const errors = validateFsmStructure({
      schema: 'jovie-factory-fsm/v1',
      entities: {
        demo: {
          stages: [
            { id: 'a', owner: 'x', maxDwellMinutes: 1, terminal: true },
            { id: 'b', owner: 'x', maxDwellMinutes: null, terminal: true },
          ],
          transitions: [{ from: 'a', to: 'b', mandatoryReceipt: 'r' }],
        },
      },
    });
    assert.match(errors.join('\n'), /terminal but has outgoing/);
  });
});
