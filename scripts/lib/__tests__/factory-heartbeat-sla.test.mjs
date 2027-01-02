import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  buildCapyCreditStallFailure,
  buildFactoryFailure,
  CAPY_CREDIT_STALL_FINGERPRINT,
  emitFactoryFailure,
  healAndEmit,
  validateFactoryFailure,
} from '../factory-failure-event.mjs';
import {
  checkHeartbeatSla,
  healPlan,
  loopsMissingSla,
  metricsMissingSla,
  validateSlaRegistry,
} from '../factory-ratchet-registry.mjs';
import {
  checkFactoryHeartbeat,
  evaluateFactoryHeartbeat,
  FACTORY_HEARTBEAT_MAX_SILENCE_MS,
} from '../json-heartbeat-receipt.mjs';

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

  it('accepts the Capy credit stall fingerprint for factory HUD', () => {
    const event = buildCapyCreditStallFailure({
      link: 'https://example.test/run',
      detail: 'org cloud credits exhausted',
    });
    expect(validateFactoryFailure(event)).toEqual([]);
    expect(event.fingerprint).toBe(CAPY_CREDIT_STALL_FINGERPRINT);
    expect(event.needsTim).toBe(true);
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
  it('heals stale metrics and records projected misses without a live text', async () => {
    const queued = [];
    const result = await healAndEmit({
      repoRoot,
      now: Date.parse('2026-12-31T01:30:00.000Z'),
      dispatch: () => {
        throw new Error('dispatch should not run');
      },
      emit: async event => ({ ok: true, action: 'dry-run', event }),
      founderQueue: queued,
      remediate: async () => ({ ok: true }),
    });
    expect(result.misses.length).toBeGreaterThan(0);
    expect(result.action).toBe('emit');
    expect(queued.every(item => item.state === 'queued')).toBe(true);
  });

  it('reuses one successful dispatch for metrics that share a workflow', async () => {
    const calls = [];
    const result = await healAndEmit({
      repoRoot,
      now: Date.parse('2027-01-02T00:00:00.000Z'),
      // Injected so a fresh shipping-slo snapshot cannot empty the plan.
      stale: [
        { id: 'mq-failure-rate', reason: 'old' },
        { id: 'pr-check-time', reason: 'old' },
      ],
      dispatch: async workflow => {
        calls.push(workflow);
        return { ok: true, reason: 'dispatched' };
      },
      emit: async () => ({ ok: true, action: 'dry-run' }),
      remediate: async () => ({ ok: true }),
    });
    expect(calls).toEqual(['shipping-slo.yml']);
    expect(
      result.healed
        .filter(step => step.workflow === 'shipping-slo.yml')
        .every(step => step.result?.ok)
    ).toBe(true);
  });
});

describe('factory heartbeat HTTP bound', () => {
  it('fails closed when the gist read times out', async () => {
    const result = await checkFactoryHeartbeat({
      fetchImpl: (_url, init) =>
        new Promise((_, reject) => {
          init.signal.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
      now: () => Date.parse('2026-12-31T01:30:00.000Z'),
      timeoutMs: 20,
    });
    expect(result).toEqual({ ok: false, reason: 'heartbeat-unreachable' });
  });
});

describe('factory heartbeat dead-man receipt', () => {
  const beat = at => JSON.stringify({ schema: 'symphony-lanes-status/v1', at });
  const now = Date.parse('2026-12-31T01:30:00.000Z');

  it('runs on the hosted liveness job and fails a 30-minute silence', () => {
    const workflow = readFileSync(
      join(repoRoot, '.github/workflows/automation-liveness.yml'),
      'utf8'
    );
    expect(workflow).toContain(
      'node scripts/automation-liveness.mjs --receipt github:jovie:factory-heartbeat-deadman'
    );
    const registry = readFileSync(
      join(repoRoot, 'canon/automation-registry.jsonl'),
      'utf8'
    );
    expect(registry).toContain(
      '"id": "github:jovie:factory-heartbeat-deadman"'
    );
    expect(registry).toContain(
      '"ledger": {"agent": "github:jovie:factory-heartbeat-deadman"}'
    );
    expect(
      evaluateFactoryHeartbeat(beat('2026-12-31T01:10:00.000Z'), now).ok
    ).toBe(true);
    const stale = evaluateFactoryHeartbeat(
      beat('2026-12-31T00:59:00.000Z'),
      now
    );
    expect(stale.ok).toBe(false);
    expect(stale.reason).toBe('heartbeat-stale');
    expect(FACTORY_HEARTBEAT_MAX_SILENCE_MS).toBe(30 * 60 * 1000);
  });

  it('fails closed on an unreadable or future heartbeat', () => {
    expect(evaluateFactoryHeartbeat('{', now).reason).toBe(
      'heartbeat-unreadable'
    );
    expect(
      evaluateFactoryHeartbeat(beat('2026-12-31T02:00:00.000Z'), now).reason
    ).toBe('heartbeat-from-future');
  });
});
