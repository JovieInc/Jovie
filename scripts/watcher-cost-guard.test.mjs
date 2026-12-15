import assert from 'node:assert/strict';
import test from 'node:test';

import {
  addedLineNumbers,
  classifyLine,
  evaluateFile,
  evaluateRegistry,
  hasCard,
  literalMs,
} from './watcher-cost-guard.mjs';

const run = (file, text, added) => {
  const headLines = text.split('\n');
  return evaluateFile({
    file,
    headLines,
    addedLineNumbers: added ?? headLines.map((_, i) => i + 1),
    baseLines: new Set(),
  });
};

test('literal durations parse', () => {
  assert.equal(literalMs('5 * 60 * 1000'), 300000);
  assert.equal(literalMs('60_000'), 60000);
  assert.equal(literalMs('30', 's'), 30000);
  assert.equal(literalMs('FIVE_MIN'), null);
});

test('a five-minute fetch poll without a card fails', () => {
  const errors = run(
    'apps/web/lib/poller.ts',
    [
      'setInterval(async () => {',
      '  await fetch("/api/x");',
      '}, 5 * 60 * 1000);',
    ].join('\n')
  );
  assert.equal(errors.length, 1);
  assert.match(
    errors[0],
    /poller\.ts:1: adds a setInterval without a watcher card/
  );
});

test('the same poll with a full card passes', () => {
  const errors = run(
    'apps/web/lib/poller.ts',
    [
      '// watcher: trigger=no webhook from vendor calls/day=288 cost=0: own API',
      '//   stop=tab hidden breaker=3 failures -> pause 1h',
      'setInterval(async () => {',
      '  await fetch("/api/x");',
      '}, 5 * 60 * 1000);',
    ].join('\n')
  );
  assert.deepEqual(errors, []);
});

test('a card missing a key does not count', () => {
  const lines = [
    '// watcher: trigger=x calls/day=1 cost=0 stop=y',
    'setInterval(f, 1000);',
  ];
  assert.equal(hasCard(lines, 1), false);
});

test('a UI-only interval with no I/O nearby passes', () => {
  assert.deepEqual(
    run(
      'apps/web/components/Clock.tsx',
      'const id = setInterval(() => setNow(Date.now()), 1000);'
    ),
    []
  );
});

test('an hourly or slower interval is not a watcher', () => {
  assert.equal(
    classifyLine('setInterval(sync, 60 * 60 * 1000);', 'apps/x.ts'),
    null
  );
  assert.equal(
    classifyLine('  refetchInterval: 2 * 60 * 60 * 1000,', 'apps/x.ts'),
    null
  );
});

test('refetchInterval is always network and needs a card', () => {
  const errors = run(
    'apps/web/lib/queries/useX.ts',
    '    refetchInterval: 30_000,'
  );
  assert.equal(errors.length, 1);
  assert.deepEqual(
    run('apps/web/lib/queries/useX.ts', '    refetchInterval: false,'),
    []
  );
});

test('sub-hourly crons, Codex heartbeats and systemd calendars need a card', () => {
  assert.equal(
    run('.github/workflows/x.yml', "    - cron: '*/5 * * * *'").length,
    1
  );
  assert.equal(
    run('scripts/codex/h.toml', 'rrule = "FREQ=MINUTELY;INTERVAL=5"').length,
    1
  );
  assert.equal(run('scripts/lanes/x.timer.sh', 'OnCalendar=*:0/5').length, 1);
  assert.deepEqual(
    run('.github/workflows/x.yml', "    - cron: '17 6 * * *'"),
    []
  );
  assert.deepEqual(
    run('.github/workflows/x.yml', "    - cron: '0 */6 * * *'"),
    []
  );
});

test('a reference to an existing schedule is not a new clock', () => {
  assert.deepEqual(
    run(
      '.github/workflows/x.yml',
      "      (github.event.schedule == '*/15 * * * *' ||"
    ),
    []
  );
});

test('a shell sleep loop that curls needs a card', () => {
  const text = [
    'while true; do',
    '  curl -s https://example.com/health',
    '  sleep 300',
    'done',
  ].join('\n');
  assert.equal(run('scripts/watch.sh', text).length, 1);
});

test('launchd StartInterval under an hour needs a card, an hour does not', () => {
  const plist = interval =>
    `<key>StartInterval</key>\n<integer>${interval}</integer>`;
  assert.equal(run('apps/macos/x.plist', plist(300)).length, 1);
  assert.deepEqual(run('apps/macos/x.plist', plist(3600)), []);
});

test('tests, fixtures and out-of-scope paths are ignored', () => {
  const poll = 'setInterval(() => fetch("/x"), 1000);';
  assert.deepEqual(run('apps/web/lib/x.test.ts', poll), []);
  assert.deepEqual(run('docs/x.ts', poll), []);
});

test('ratchet: a line that already existed in the base file is not new', () => {
  const line = 'setInterval(() => fetch("/x"), 1000);';
  const errors = evaluateFile({
    file: 'apps/web/lib/x.ts',
    headLines: ['// moved', line],
    addedLineNumbers: [1, 2],
    baseLines: new Set([line]),
  });
  assert.deepEqual(errors, []);
});

test('hunk headers map to HEAD line numbers', () => {
  const patch = ['@@ -10,0 +11,2 @@', '+a', '+b', '@@ -40 +42 @@', '+c'].join(
    '\n'
  );
  assert.deepEqual(addedLineNumbers(patch), [11, 12, 42]);
});

test('new sub-hourly registry entries need a watcher card; existing ones do not', () => {
  const existing = JSON.stringify({
    id: 'a',
    status: 'live',
    trigger: { schedule: '*/5 * * * *' },
  });
  const fresh = JSON.stringify({
    id: 'b',
    status: 'live',
    trigger: { schedule: 'every 10m' },
  });
  const carded = JSON.stringify({
    id: 'c',
    status: 'live',
    trigger: { schedule: '*/10 * * * *' },
    watcher: {
      trigger: 't',
      callsPerDay: 144,
      costPerDay: '0',
      stop: 's',
      breaker: 'b',
    },
  });
  const daily = JSON.stringify({
    id: 'd',
    status: 'live',
    trigger: { schedule: '17 6 * * *' },
  });
  const errors = evaluateRegistry({
    baseText: existing,
    headText: [existing, fresh, carded, daily].join('\n'),
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /new entry b/);
});
