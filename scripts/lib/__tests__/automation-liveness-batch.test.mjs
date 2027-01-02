import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  evaluateEntry,
  LIVENESS_BATCH_FINGERPRINT,
  livenessDecisions,
  loadRegistry,
} from '../automation-registry.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const registry = loadRegistry(repoRoot);
const NOW = Date.parse('2026-10-20T20:00:00.000Z');
const iso = minutesAgo => new Date(NOW - minutesAgo * 60_000).toISOString();

describe('liveness batch remediation (JOV-18284)', () => {
  const entry = registry.entries.find(row => row.id === 'gem:lanes-tick');

  it('groups critical reds into one batch remediation', () => {
    const staleA = evaluateEntry(
      entry,
      { ok: true, lastProofAt: iso(31) },
      NOW
    );
    const staleB = evaluateEntry(
      registry.entries.find(
        row => row.id === 'github:jovie:golden-path-nightly'
      ),
      { ok: true, lastProofAt: iso(40) },
      NOW
    );
    const report = { results: [staleA, staleB] };
    expect(livenessDecisions(report)).toMatchObject([
      {
        action: 'red',
        fingerprint: LIVENESS_BATCH_FINGERPRINT,
        id: 'batch',
      },
    ]);
    const allFresh = {
      results: [
        evaluateEntry(entry, { ok: true, lastProofAt: iso(3) }, NOW),
        evaluateEntry(
          registry.entries.find(
            row => row.id === 'github:jovie:golden-path-nightly'
          ),
          { ok: true, lastProofAt: iso(3) },
          NOW
        ),
      ],
    };
    expect(
      livenessDecisions(allFresh, { [LIVENESS_BATCH_FINGERPRINT]: 'red' })
    ).toEqual([
      { action: 'green', fingerprint: LIVENESS_BATCH_FINGERPRINT, id: 'batch' },
    ]);
  });
});
