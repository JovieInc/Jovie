import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { observeCrons } from '../cron-failures.mjs';

const { crons } = JSON.parse(
  readFileSync(
    new URL('../../../apps/web/vercel.json', import.meta.url),
    'utf8'
  )
);
const path = '/api/cron/daily-maintenance';
const daily = [{ path, schedule: '0 0 * * *' }];
const midnight = Date.UTC(2026, 11, 24);
const minute = 60000;
const day = 1440 * minute;
const summary = {
  type: 'summary',
  data: {
    pagination: { hasMore: false },
    excludedIntervals: [],
    recordsReturned: 0,
  },
};
function request(time, httpStatus, requestPath = path) {
  return {
    type: 'request',
    data: {
      requestPath,
      httpStatus,
      timestamp: new Date(time).toISOString(),
      requestMethod: 'GET',
      requestHostname: 'jovie-build.vercel.app',
    },
  };
}
/** @param {unknown} [footer] Intentionally malformed inputs exercise incomplete windows. */
function run(at, rows, previous = {}, routes = daily, footer = summary) {
  if (footer === summary)
    footer = {
      ...summary,
      data: { ...summary.data, recordsReturned: rows.length },
    };
  return observeCrons(
    routes,
    previous,
    [...rows, footer].map(x => JSON.stringify(x)).join('\n'),
    at,
    at + 60 * minute
  );
}

test('every configured path can report a miss at its UTC slot, independently of other routes', () => {
  const state = observeCrons(
    crons,
    {},
    JSON.stringify(summary),
    midnight,
    midnight + day
  );
  assert.deepEqual(Object.keys(state).sort(), crons.map(x => x.path).sort());
  for (const cron of crons) assert.equal(state[cron.path].alert, 'missed');
  assert.equal(state['/api/cron/summer-canary'], undefined);
});

test('207 then 403 opens one incident, no duplicate on overlapping reads, 200 clears and rearms', () => {
  let state = {};
  const changes = [];
  for (const [i, status] of [207, 403, 500, 200, 207, 207].entries()) {
    const time = midnight + i * day;
    state = run(time, [request(time, status)], state);
    const replay = run(time, [request(time, status)], state);
    assert.deepEqual(replay, state);
    if (state[path].pending) {
      changes.push(...state[path].pending);
      delete state[path].pending;
    }
  }
  assert.deepEqual(changes, [403, 'recovered', 207]);
});

test('a missed run opens once, manual kicks cannot clear it, a scheduled success clears it', () => {
  const first = run(midnight, [
    request(midnight, 200, path + '?only=ingestion'),
  ]);
  assert.deepEqual(first[path].pending, ['missed']);
  delete first[path].pending;
  const second = run(midnight + day, [], first);
  assert.equal(second[path].pending, undefined);
  assert.deepEqual(
    run(midnight + 2 * day, [request(midnight + 2 * day, 200)], second)[path]
      .pending,
    ['recovered']
  );
});

test('no early miss and no invented outage or recovery from incomplete logs', () => {
  assert.deepEqual(
    observeCrons(
      daily,
      {},
      JSON.stringify(summary),
      midnight,
      midnight + 5 * minute
    ),
    {}
  );
  for (const footer of [
    null,
    { type: 'warning' },
    { ...summary, data: { pagination: { hasMore: true } } },
    {
      ...summary,
      data: { pagination: { hasMore: false }, excludedIntervals: [{}] },
    },
  ]) {
    assert.throws(() => run(midnight, [], {}, daily, footer));
  }
  assert.throws(() => run(midnight, [request(midnight, undefined)]));
  assert.throws(() => run(midnight, [request(midnight - day, 200)]));
});

test('a miss followed by a recovery between two polls still raises and clears', () => {
  const jobs = run(midnight, [request(midnight + 30 * minute, 200)], {}, [
    { path, schedule: '*/30 * * * *' },
  ]);
  assert.deepEqual(jobs[path].pending, ['missed', 'recovered']);
});

test('the existing intake gets one route-specific failure and one resolution, with delivery retried until acknowledged', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'cron-alert-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'scripts'));
  writeFileSync(
    join(cwd, 'scripts/remediation-signal-intake.mjs'),
    `
 import {appendFileSync,writeFileSync} from 'node:fs';
 const env=process.env;
 if(env.SIMULATE_DROP)process.exit(1);
 appendFileSync("sent",JSON.stringify([env.REMEDIATION_FINGERPRINT,env.REMEDIATION_DETAIL,env.REMEDIATION_CONCLUSION])+'\\n');
 writeFileSync(env.REMEDIATION_STATE_FILE,env.REMEDIATION_CONCLUSION==='success'?'green':'red');
 `
  );
  const file = join(cwd, 'log-state.json');
  const deliver = (drop = false) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(
          new URL('../../deliver-cron-alerts.mjs', import.meta.url)
        ),
      ],
      { cwd, env: drop ? { SIMULATE_DROP: '1' } : {} }
    ).status;
  let jobs = {};
  for (const [i, status] of [207, 207, 403, 200].entries()) {
    const time = midnight + i * day;
    jobs = run(time, [request(time, status)], jobs);
    writeFileSync(file, JSON.stringify({ crons: jobs }));
    if (i === 1) assert.equal(deliver(true), 1);
    assert.equal(deliver(), 0);
    jobs = JSON.parse(readFileSync(file, 'utf8')).crons;
  }
  assert.deepEqual(
    readFileSync(join(cwd, 'sent'), 'utf8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line)),
    [
      [
        'production-cron-daily-maintenance',
        'Production cron ' + path + ' — HTTP 207',
        'failure',
      ],
      [
        'production-cron-daily-maintenance',
        'Production cron ' + path + ' — recovered',
        'success',
      ],
    ]
  );
});

test('Spend Guard queries production requests and keeps route history when telemetry is incomplete', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'cron-history-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const bin = join(cwd, 'fixture.mjs');
  writeFileSync(
    bin,
    `
 const args=process.argv.slice(2);
 if(args[1]!=='requests')process.exit(0);
 const option=flag=>args[args.indexOf(flag)+1];
 if(option('--environment')!=='production'||option('-p')!=='jovie'||!option('--query').includes('requestMethod:GET'))process.exit(1);
 const end=Date.parse(option('--until'));
 const latest=Math.floor((end-900000)/1800000)*1800000;
 const first=Date.parse(option('--since'));
 const slots=[latest, latest-1800000, latest-3600000, latest-5400000].filter(t=>t>=first);
 for (const timestamp of slots){
 console.log(JSON.stringify({type:'request',data:{requestMethod:'GET',requestHostname:'jovie-build.vercel.app',requestPath:'/api/cron/queue-tick',timestamp,httpStatus:500}}));
 }
 console.log(JSON.stringify({type:'summary',recordsReturned:slots.length,pagination:{hasMore:!!process.env.PARTIAL},excludedIntervals:[]}));
 `
  );
  function poll(partial) {
    const result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL('../../vercel-log-errors.mjs', import.meta.url)),
        '--projects',
        'jovie',
        '--state',
        'log-state.json',
      ],
      {
        cwd,
        env: {
          VERCEL_BIN: process.execPath + ' ' + bin,
          PARTIAL: partial ? '1' : '',
        },
        encoding: 'utf8',
      }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.ok(JSON.parse(result.stdout).itemCount > 0);
    return JSON.parse(readFileSync(join(cwd, 'log-state.json'), 'utf8')).crons;
  }
  const ok = poll(false);
  assert.deepEqual(ok['/api/cron/queue-tick'].pending, [500]);
  const partial = poll(true);
  assert.deepEqual(partial['/api/cron/queue-tick'], ok['/api/cron/queue-tick']);
  assert.deepEqual(partial.monitor.pending, ['unavailable']);
});
