import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { agentsStopped } from '../agents-kill-switch.mjs';
import { SELF_HEAL_MAX_ATTEMPTS } from '../self-heal-attempt-cap.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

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

test('agent start paths honor the kill switch', () => {
  const lifecycle = readFileSync(
    join(root, 'scripts/lanes/lifecycle.py'),
    'utf8'
  );
  assert.match(lifecycle, /AGENTS_KILL_SWITCH = "JOVIE_AGENTS_STOPPED"/);
  assert.match(lifecycle, /def agents_stopped\(/);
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
