import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { healAndEmit } from '../../factory-heartbeat-heal.mjs';
import {
  buildFactoryFailure,
  emitFactoryFailure,
  validateFactoryFailure,
} from '../factory-failure-event.mjs';
import {
  checkHeartbeatSla,
  healPlan,
  loopsMissingSla,
  metricsMissingSla,
  validateSlaRegistry,
} from '../factory-heartbeat-sla.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

describe('factory heartbeat SLA', () => {
  it('accepts the checked-in SLA registry, metrics, and live loops', () => {
    expect(checkHeartbeatSla(repoRoot)).toEqual([]);
  });

  it('fails when a required subject has no SLA', () => {
    expect(
      validateSlaRegistry({
        schema: 'jovie.factory-heartbeat-slas/v1',
        subjects: [
          {
            id: 'merge-queue',
            kind: 'queue',
            slaMinutes: 60,
            heal: 're-enqueue',
            owner: 'gem',
          },
        ],
      }).join('\n')
    ).toContain('required subject project-thread has no SLA');
  });

  it('fails when a live loop has no SLA', () => {
    expect(
      loopsMissingSla({
        entries: [{ id: 'github:jovie:silent', status: 'live' }],
      })
    ).toEqual(['github:jovie:silent']);
  });

  it('fails when a registered metric has no SLA', () => {
    expect(
      metricsMissingSla({
        entries: [{ id: 'mq-failure-rate', slaMinutes: 0 }],
      })
    ).toEqual(['mq-failure-rate']);
  });

  it('plans a shipping-slo re-run for stale SLO metrics', () => {
    expect(
      healPlan([
        { id: 'mq-failure-rate', reason: 'old' },
        { id: 'warn-only-inventory', reason: 'old' },
      ])
    ).toEqual([
      {
        id: 'mq-failure-rate',
        action: 're-run',
        workflow: 'shipping-slo.yml',
        reason: 'old',
      },
      {
        id: 'warn-only-inventory',
        action: 're-run',
        workflow: null,
        reason: 'old',
      },
    ]);
  });
});

describe('factory failure event', () => {
  it('accepts the CAMT-87 event shape', () => {
    const event = buildFactoryFailure({
      source: 'factory-heartbeat:mq-failure-rate',
      link: 'https://github.com/JovieInc/Jovie/actions/runs/1',
      fingerprint: 'factory-heartbeat-mq-failure-rate',
    });
    expect(validateFactoryFailure(event)).toEqual([]);
    expect(event.schema).toBe('jovie.factory-failure/v1');
    expect(event.acked).toBe(false);
  });

  it('dry-runs emit when Linear intake has no key', async () => {
    const event = buildFactoryFailure({
      source: 'factory-heartbeat:mq-failure-rate',
      link: 'https://example.test/run',
      fingerprint: 'factory-heartbeat-mq-failure-rate',
    });
    const result = await emitFactoryFailure(event, {
      apiKey: '',
      env: {},
    });
    expect(result.ok).toBe(true);
    expect(result.action).toBe('dry-run');
  });
});

describe('factory heartbeat heal', () => {
  it('does nothing when live metrics are fresh', async () => {
    const result = await healAndEmit({
      repoRoot,
      dispatch: () => {
        throw new Error('dispatch should not run');
      },
    });
    expect(result.action).toBe('fresh');
    expect(result.ok).toBe(true);
  });
});
