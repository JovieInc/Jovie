import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { agentsStopped } from '../agents-kill-switch.mjs';
import {
  evaluateFactoryHeartbeat,
  FACTORY_HEARTBEAT_MAX_SILENCE_MS,
} from '../factory-heartbeat-deadman.mjs';
import { SELF_HEAL_MAX_ATTEMPTS } from '../self-heal-attempt-cap.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const NOW = Date.parse('2026-12-31T01:30:00.000Z');

function beat(at) {
  return JSON.stringify({ schema: 'symphony-lanes-status/v1', at });
}

test('fresh factory heartbeat passes and a 30-minute silence fails closed', () => {
  assert.equal(
    evaluateFactoryHeartbeat(beat('2026-12-31T01:10:00.000Z'), NOW).ok,
    true
  );
  const stale = evaluateFactoryHeartbeat(beat('2026-12-31T00:59:00.000Z'), NOW);
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, 'heartbeat-stale');
  assert.equal(FACTORY_HEARTBEAT_MAX_SILENCE_MS, 30 * 60 * 1000);
});

test('unreadable or future heartbeats fail closed', () => {
  assert.equal(
    evaluateFactoryHeartbeat('{', NOW).reason,
    'heartbeat-unreadable'
  );
  assert.equal(
    evaluateFactoryHeartbeat(beat('2026-12-31T02:00:00.000Z'), NOW).reason,
    'heartbeat-from-future'
  );
});

test('the kill switch stops only when JOVIE_AGENTS_STOPPED=1', () => {
  assert.equal(agentsStopped({}), false);
  assert.equal(agentsStopped({ JOVIE_AGENTS_STOPPED: '1' }), true);
  assert.equal(agentsStopped({ JOVIE_AGENTS_STOPPED: '0' }), false);
});

test('self-heal caps stay at or under three attempts', () => {
  assert.equal(SELF_HEAL_MAX_ATTEMPTS, 3);
  const files = {
    'scripts/lanes/pr_events.py': /INFRA_RERUN_MAX_ATTEMPT = (\d+)/,
    'scripts/lanes/integration_probes.py': /HEAL_MAX = (\d+)/,
    'scripts/lanes/lane_runner.py': /MAX_FIX_ATTEMPTS = (\d+)/,
    'scripts/lib/escaped-defect-closure.mjs':
      /MAX_AUTOMATIC_REMEDIATION_ATTEMPTS = (\d+)/,
    'scripts/lib/main-red-eject.mjs': /MAX_ATTEMPTS_PER_CHANGE = (\d+)/,
  };
  for (const [file, pattern] of Object.entries(files)) {
    const match = readFileSync(join(root, file), 'utf8').match(pattern);
    assert.ok(match, file);
    assert.ok(
      Number(match[1]) <= SELF_HEAL_MAX_ATTEMPTS,
      `${file} ${match[1]}`
    );
  }
});

test('hosted liveness runs the external heartbeat dead-man', () => {
  const workflow = readFileSync(
    join(root, '.github/workflows/automation-liveness.yml'),
    'utf8'
  );
  assert.match(workflow, /node scripts\/factory-heartbeat-deadman\.mjs/);
  const registry = readFileSync(
    join(root, 'canon/automation-registry.jsonl'),
    'utf8'
  );
  assert.match(
    registry,
    /"id": "github:jovie:factory-heartbeat-deadman".*"ledger": \{"agent": "github:jovie:factory-heartbeat-deadman"\}/
  );
  const cli = readFileSync(
    join(root, 'scripts/factory-heartbeat-deadman.mjs'),
    'utf8'
  );
  assert.match(cli, /startFleetRun/);
});

test('agent start paths honor the kill switch', () => {
  const files = [
    'scripts/lanes/lane_runner.py',
    'scripts/lanes/reason_lane.py',
    'scripts/lanes/reason_dispatch.py',
    'scripts/ovie-factory/dispatch.mts',
    'scripts/swarm/pr_remediation_swarm.py',
    'scripts/lib/rolling-ci-fx.mjs',
  ];
  for (const file of files) {
    const source = readFileSync(join(root, file), 'utf8');
    assert.match(
      source,
      /JOVIE_AGENTS_STOPPED|agents_stopped|agentsStopped/,
      file
    );
  }
});
