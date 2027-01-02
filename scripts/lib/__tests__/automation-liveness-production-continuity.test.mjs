import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { runLiveness } from '../../automation-liveness.mjs';
import {
  LIVENESS_BATCH_FINGERPRINT,
  livenessDecisions,
  livenessFingerprint,
  loadRegistry,
} from '../automation-registry.mjs';

const ID = 'github:jovie:production-continuity';
const registry = loadRegistry(
  fileURLToPath(new URL('../../../', import.meta.url))
);
const NOW = Date.parse('2026-12-02T17:02:19Z');
const OLD = '2026-12-02T16:25:08Z';
const RECENT = '2026-12-02T16:57:33Z';

it.each([
  ['success', 'completed', 'main', 'fresh', 'green'],
  ['failure', 'completed', 'main', 'fresh', 'green'],
  ['cancelled', 'completed', 'main', 'stale', 'red'],
  ['success', 'in_progress', 'main', 'stale', 'red'],
  ['success', 'completed', 'feature', 'stale', 'red'],
])(
  'rechecks stale continuity history with an unfiltered page (%s, %s, %s)',
  async (conclusion, status, branch, expectedStatus, action) => {
    const fetchImpl = vi.fn(async input => {
      const url = new URL(input);
      expect(url.pathname).toBe(
        '/repos/JovieInc/Jovie/actions/workflows/production-continuity.yml/runs'
      );
      if (url.searchParams.has('status')) {
        return Response.json({
          workflow_runs: [
            { id: 46925223913, conclusion: 'success', updated_at: OLD },
          ],
        });
      }
      expect([...url.searchParams.keys()]).toEqual(['per_page']);
      return Response.json({
        workflow_runs: [
          {
            id: 46930008697,
            status,
            conclusion,
            head_branch: branch,
            updated_at: RECENT,
          },
        ],
      });
    });
    const { report } = await runLiveness({
      registry: {
        ...registry,
        entries: registry.entries.filter(entry => entry.id === ID),
      },
      nowMs: NOW,
      fetchImpl,
      incidents: { leases: [], errors: [] },
    });

    expect(report.results).toEqual([
      expect.objectContaining({
        id: ID,
        status: expectedStatus,
        lastProofAt: new Date(
          expectedStatus === 'fresh' ? RECENT : OLD
        ).toISOString(),
      }),
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const previous =
      action === 'green' ? { [livenessFingerprint(ID)]: 'red' } : {};
    if (action === 'red') {
      expect(livenessDecisions(report, previous)).toEqual([
        expect.objectContaining({
          action: 'red',
          fingerprint: LIVENESS_BATCH_FINGERPRINT,
          id: 'batch',
          ids: [ID],
        }),
      ]);
    } else {
      expect(livenessDecisions(report, previous)).toEqual([
        expect.objectContaining({ action, id: ID }),
      ]);
    }
  }
);
