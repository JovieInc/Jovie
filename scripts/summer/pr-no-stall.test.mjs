import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';

import {
  AGENT_BRANCH_RE,
  classifyOpenPr,
  emptyHeadBump,
  inventoryOpenPrs,
  isSafeBranchName,
  parseArgs,
  requiredChecksSettledGreen,
  SCHEMA,
} from './pr-no-stall.mjs';

it('authenticates a reclaim push with the App credential after checkout', async t => {
  const workflow = readFileSync(
    new URL('../../.github/workflows/summer-pr-no-stall.yml', import.meta.url),
    'utf8'
  );
  const checkout = workflow.match(
    /^      - name: Checkout\n(?<step>(?:^        [^\n]*\n|\n)+)/m
  )?.groups?.step;
  assert.ok(checkout, 'the managed checkout step must exist');
  const persistsCheckoutCredential = !/^ {10}persist-credentials: false$/m.test(
    checkout
  );

  const temp = mkdtempSync(join(tmpdir(), 'no-stall-reclaim-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const cwd = join(temp, 'source');
  const bare = join(temp, 'remote.git');
  execFileSync('git', ['init', '-q', cwd]);
  execFileSync('git', ['init', '-q', '--bare', bare]);
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Summer test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-qm',
      'fixture branch',
      '--allow-empty',
    ],
    { cwd }
  );

  const fixtureAppCredential = 'reclaim-app-fixture';
  const appAuthorization = `Basic ${Buffer.from(
    `x-access-token:${fixtureAppCredential}`
  ).toString('base64')}`;
  const received = [];
  const advertisement = execFileSync('git', [
    'receive-pack',
    '--stateless-rpc',
    '--advertise-refs',
    bare,
  ]);
  const server = createServer((request, response) => {
    received.push(request.headers.authorization);
    if (request.headers.authorization !== appAuthorization) {
      response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="fixture"' });
      response.end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': 'application/x-git-receive-pack-advertisement',
    });
    response.end(
      Buffer.concat([
        Buffer.from('001f# service=git-receive-pack\n0000'),
        advertisement,
      ])
    );
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const endpoint = `http://127.0.0.1:${address.port}`;
  if (persistsCheckoutCredential) {
    execFileSync(
      'git',
      [
        'config',
        '--local',
        `http.${endpoint}/.extraheader`,
        'Authorization: Basic checkout-workflow-fixture',
      ],
      { cwd }
    );
  }
  const remoteUrl = new URL('/remote.git', endpoint);
  remoteUrl.username = 'x-access-token';
  remoteUrl.password = fixtureAppCredential;

  await assert.doesNotReject(
    promisify(execFile)(
      'git',
      [
        '-c',
        'credential.helper=',
        'push',
        '--dry-run',
        remoteUrl.href,
        'HEAD:refs/heads/codex/fixture',
      ],
      { cwd, timeout: 5000 }
    ),
    'a reclaim push must authenticate with the App URL'
  );
  assert.equal(received.at(-1), appAuthorization);
});

const NOW = Date.parse('2026-11-20T20:00:00Z');

const GREEN_ROLLUP = [
  { name: 'PR Ready', status: 'COMPLETED', conclusion: 'SUCCESS' },
  { name: 'Source Validation', status: 'COMPLETED', conclusion: 'SUCCESS' },
];

const FAIL_ROLLUP = [
  { name: 'PR Ready', status: 'COMPLETED', conclusion: 'FAILURE' },
];

describe('pr-no-stall classifier', () => {
  it('exports a stable receipt schema', () => {
    assert.equal(SCHEMA, 'jovie-summer-pr-no-stall/v1');
  });

  it('recognizes cursor/ and sibling agent prefixes the old harness missed', () => {
    assert.equal(
      AGENT_BRANCH_RE.test('cursor/summer-no-stall-watchdog-9c4a'),
      true
    );
    assert.equal(
      AGENT_BRANCH_RE.test('glm/golden-path-copy-waitlist-claim'),
      true
    );
    assert.equal(AGENT_BRANCH_RE.test('screenshots/auto-update'), false);
  });

  it('requires settled-green checks for admission-deadlock even when BLOCKED', () => {
    const row = classifyOpenPr(
      {
        number: 25075,
        title: 'retire seer',
        isDraft: false,
        mergeable: 'MERGEABLE',
        mergeStateStatus: 'BLOCKED',
        headRefName: 'chore/retire-seer-controller-review',
        updatedAt: '2026-11-11T20:00:00Z',
        labels: [{ name: 'lane-fix-red' }],
        statusCheckRollup: GREEN_ROLLUP,
      },
      { nowMs: NOW, idleHours: 6 }
    );
    assert.equal(row.class, 'admission-deadlock');
    assert.equal(row.action, 'empty-head-bump');
  });

  it('does not bump BLOCKED heads with failing required checks', () => {
    const row = classifyOpenPr(
      {
        number: 99,
        isDraft: false,
        mergeable: 'MERGEABLE',
        mergeStateStatus: 'BLOCKED',
        headRefName: 'cursor/failing-head',
        updatedAt: '2026-11-11T20:00:00Z',
        labels: ['lane-fix-red'],
        statusCheckRollup: FAIL_ROLLUP,
      },
      { nowMs: NOW }
    );
    assert.notEqual(row.class, 'admission-deadlock');
  });

  it('skips cross-repository / fork PRs', () => {
    const row = classifyOpenPr(
      {
        number: 3,
        isDraft: false,
        mergeable: 'MERGEABLE',
        mergeStateStatus: 'BLOCKED',
        headRefName: 'cursor/fork-branch',
        updatedAt: '2026-11-11T20:00:00Z',
        labels: ['lane-fix-red'],
        statusCheckRollup: GREEN_ROLLUP,
        isCrossRepository: true,
      },
      { nowMs: NOW }
    );
    assert.equal(row.class, 'cross-repo');
    assert.equal(row.action, 'none');
  });

  it('does not reclaim stop-labeled PRs (Tim)', () => {
    const row = classifyOpenPr(
      {
        number: 1,
        isDraft: false,
        mergeable: 'MERGEABLE',
        headRefName: 'cursor/x',
        updatedAt: '2026-11-11T20:00:00Z',
        labels: ['lane-fix-red', 'hold'],
        statusCheckRollup: GREEN_ROLLUP,
      },
      { nowMs: NOW }
    );
    assert.equal(row.class, 'tim-or-hold');
  });

  it('flags draft-green stale for auto-ready', () => {
    const row = classifyOpenPr(
      {
        number: 25698,
        isDraft: true,
        mergeable: 'MERGEABLE',
        headRefName: 'chloe/jov-12405-connector-docs',
        updatedAt: '2026-11-19T03:00:00Z',
        labels: ['lane-fix-green', 'lane-fix-stale'],
      },
      { nowMs: NOW }
    );
    assert.equal(row.class, 'draft-green-stale');
  });

  it('requests repair after six idle hours even without a lane-fix label', () => {
    const pr = {
      number: 20874,
      isDraft: true,
      labels: ['open-pr-cap'],
      updatedAt: new Date(NOW - 6 * 3600000).toISOString(),
      statusCheckRollup: [
        { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' },
      ],
    };
    assert.equal(classifyOpenPr(pr, { nowMs: NOW }).action, 'auto-ready');
    assert.notEqual(
      classifyOpenPr(pr, { nowMs: NOW - 1 }).action,
      'auto-ready'
    );
  });

  it('never spends an apply slot on a parked draft (JOV-17728)', () => {
    const draft = (number, body) => ({
      number,
      body,
      isDraft: true,
      mergeable: 'MERGEABLE',
      headRefName: `codex/draft-${number}`,
      updatedAt: '2026-11-19T03:00:00Z',
      labels: ['lane-fix-green'],
    });
    const parked = [1, 2, 3, 4, 5].map(number =>
      draft(number, 'WIP\n<!-- jovie-auto-ready: park -->')
    );
    const waiting = draft(6, 'Ships.\n<!-- jovie-auto-ready: on-green -->');
    const report = inventoryOpenPrs([...parked, waiting], { nowMs: NOW });
    assert.deepEqual(
      report.actionable.map(row => row.number),
      [6]
    );
    assert.equal(report.byClass['draft-parked'], 5);
  });

  it('wakes the release sweep on a merge only when an unparked draft is open', () => {
    const workflow = readFileSync(
      new URL(
        '../../.github/workflows/summer-pr-no-stall.yml',
        import.meta.url
      ),
      'utf8'
    );
    const step = workflow.slice(
      workflow.indexOf('- name: Release drafts waiting for lane room')
    );
    assert.match(step, /github\.event_name == 'push'/);
    assert.match(step, /outputs\.unparked_drafts != '0'/);
    assert.match(step, /event_type=clock_auto_ready_green_drafts/);
  });

  it('inventories counts by class', () => {
    const report = inventoryOpenPrs(
      [
        {
          number: 1,
          isDraft: false,
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'BLOCKED',
          headRefName: 'cursor/a',
          updatedAt: '2026-11-11T20:00:00Z',
          labels: ['lane-fix-red'],
          statusCheckRollup: GREEN_ROLLUP,
        },
        {
          number: 2,
          isDraft: true,
          mergeable: 'MERGEABLE',
          headRefName: 'codex/b',
          updatedAt: '2026-11-19T03:00:00Z',
          labels: ['lane-fix-green'],
        },
      ],
      { nowMs: NOW }
    );
    assert.equal(report.byClass['admission-deadlock'], 1);
    assert.equal(report.byClass['draft-green-stale'], 1);
  });

  it('rejects unsafe branch names', () => {
    assert.equal(isSafeBranchName('cursor/ok-branch'), true);
    assert.equal(isSafeBranchName('evil$(reboot)'), false);
    assert.equal(isSafeBranchName('main'), false);
    assert.equal(requiredChecksSettledGreen({ statusCheckRollup: [] }), false);
  });

  it('treats StatusContext.state FAILURE/ERROR/PENDING as not green', () => {
    assert.equal(
      requiredChecksSettledGreen({
        statusCheckRollup: [
          ...GREEN_ROLLUP,
          {
            __typename: 'StatusContext',
            context: 'Fork PR Gate',
            state: 'SUCCESS',
          },
        ],
      }),
      true
    );
    assert.equal(
      requiredChecksSettledGreen({
        statusCheckRollup: [
          {
            __typename: 'StatusContext',
            context: 'ci/travis',
            state: 'FAILURE',
          },
        ],
      }),
      false
    );
    assert.equal(
      requiredChecksSettledGreen({
        statusCheckRollup: [
          { __typename: 'StatusContext', context: 'ci', state: 'PENDING' },
        ],
      }),
      false
    );
    assert.equal(
      requiredChecksSettledGreen({
        statusCheckRollup: [
          { __typename: 'StatusContext', context: 'ci', state: 'ERROR' },
        ],
      }),
      false
    );
  });

  it('inventory-only main exits 0 when deadlocks are present', async () => {
    const { main } = await import('./pr-no-stall.mjs');
    const code = main(['--json'], {
      listPrs: () => [
        {
          number: 1,
          isDraft: false,
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'BLOCKED',
          headRefName: 'cursor/deadlock',
          updatedAt: '2026-11-11T20:00:00Z',
          labels: ['lane-fix-red'],
          statusCheckRollup: GREEN_ROLLUP,
        },
      ],
      nowMs: NOW,
    });
    assert.equal(code, 0);
  });

  it('apply exits non-zero when any empty-head bump fails', async () => {
    const { main } = await import('./pr-no-stall.mjs');
    const run = (cmd, args) => {
      if (cmd === 'git' && args[0] === 'push') {
        return { status: 1, stdout: '', stderr: 'push rejected' };
      }
      return { status: 0, stdout: '', stderr: '' };
    };
    const code = main(['--apply', '--json', '--limit', '1'], {
      run,
      nowMs: NOW,
      listPrs: () => [
        {
          number: 7,
          isDraft: false,
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'BLOCKED',
          headRefName: 'cursor/bump-fail',
          updatedAt: '2026-11-11T20:00:00Z',
          labels: ['lane-fix-red'],
          statusCheckRollup: GREEN_ROLLUP,
        },
      ],
    });
    assert.equal(code, 1);
  });

  it('emptyHeadBump uses git argv arrays and refuses shell-meta branches', () => {
    const calls = [];
    const run = (cmd, args) => {
      calls.push([cmd, ...args]);
      return { status: 0, stdout: '', stderr: '' };
    };
    const refused = emptyHeadBump({ number: 1, branch: 'evil`id`' }, { run });
    assert.equal(refused.ok, false);
    assert.equal(calls.length, 0);

    const ok = emptyHeadBump(
      { number: 2, branch: 'cursor/safe-branch' },
      { run }
    );
    assert.equal(ok.ok, true);
    assert.equal(calls[0][0], 'git');
    assert.deepEqual(calls[0].slice(1), [
      'fetch',
      'origin',
      'cursor/safe-branch',
    ]);
    assert.equal(
      calls.every(c => c[0] === 'git'),
      true
    );
  });

  it('parses CLI flags', () => {
    assert.deepEqual(
      parseArgs(['--apply', '--limit', '3', '--idle-hours=12', '--json']),
      {
        apply: true,
        limit: 3,
        idleHours: 12,
        json: true,
        help: false,
      }
    );
  });
});
