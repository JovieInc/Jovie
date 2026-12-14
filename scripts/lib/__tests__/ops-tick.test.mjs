import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { migrate } from '../../hostops/install-traffic-probe.mjs';
import { tick } from '../../hostops/ops-tick.mjs';

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ops-tick-'));
  t.onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('healthy tooling backs off independently of a failing opt-in monitor', t => {
  const home = sandbox(t);
  const tools = join(home, '.jovie/tooling-health');
  const codex = join(home, '.codex-fast-reset-monitor');
  mkdirSync(tools, { recursive: true });
  mkdirSync(codex);
  const calls = [];
  const alerts = [];
  const step = minutes => {
    const now = minutes * 60000;
    tick({
      home,
      now,
      notify: name => alerts.push(name),
      run(command) {
        calls.push([minutes, command]);
        if (command === '/usr/bin/python3') return { status: 2 };
        writeFileSync(
          join(tools, 'latest.json'),
          JSON.stringify({ at: new Date(now).toISOString(), status: 'ok' })
        );
        return { status: 0 };
      },
    });
  };
  step(0);
  writeFileSync(join(codex, 'ops-tick.enabled'), '');
  for (const m of [5, 10, 15, 20, 25, 30]) step(m);
  assert.deepEqual(calls, [
    [0, '/bin/zsh'],
    [5, '/usr/bin/python3'],
    [10, '/bin/zsh'],
    [10, '/usr/bin/python3'],
    [30, '/bin/zsh'],
    [30, '/usr/bin/python3'],
  ]);
  assert.deepEqual(alerts, ['codex']);
  writeFileSync(join(codex, 'state.json'), '{"mode":"activation_pending"}');
  writeFileSync(join(tools, 'disabled'), '');
  step(50);
  assert.equal(calls.length, 6);
});

test('traffic gates the existing search and preserves the host verdict path', t => {
  const dir = sandbox(t);
  const script = migrate(`set -eu
term=test
search_ok=true; search_ms=123; err=""
metrics='{}'
sql="operation in ('query','search') and created_at > now() - interval '1 hour'"
metrics="$SAMPLE"
bad=true
schema='traffic_1h:$m'
echo "$term $search_ok $search_ms $err"`);
  const sample = SAMPLE =>
    execFileSync('bash', ['-c', script], {
      env: { PATH: process.env.PATH, RUN_DIR: dir, SAMPLE },
      encoding: 'utf8',
    }).trim();
  assert.equal(
    sample('{"search":{"p95":310,"n":7,"errs":0}}'),
    'traffic true 310'
  );
  assert.match(
    sample('{"search":{"p95":220,"n":1,"errs":1}}'),
    /traffic_failed/
  );
  assert.match(sample(''), /traffic_unavailable/);
  assert.equal(sample('{"query":{"n":4}}'), 'test true 123');
  assert.match(sample('{}'), /no_search_receipt/);
  assert.throws(() => migrate(script));
  assert.throws(() => migrate('echo unknown'));
});

test('Pen watches saves and only sweeps hourly; shared tick refuses duplicate plists', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const pen = read('../../hostops/install-pen-review.sh');
  assert.match(pen, /<key>WatchPaths<\/key>/);
  assert.match(pen, /StartInterval<\/key><integer>3600<\/integer>/);
  const install = read('../../install-tooling-health.sh');
  assert.match(
    install,
    /co\.jovie\.tooling-health com\.timwhite\.codex-fast-reset-monitor/
  );
  assert.match(install, /ops-tick\.mjs/);
});
