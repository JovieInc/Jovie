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
import path from 'node:path';
import test from 'node:test';
import { publicationPriority } from './lib/pr-publication.mjs';
import { draftBody, main } from './pr-open.mjs';

test('declining reserve never raises ordinary feature, docs or unqualified priority', () => {
  const repair = {
    title: 'fix(ci): regression',
    body: '',
    labels: [],
    files: [{ filename: '.github/workflows/ci.yml' }],
    evidence: {
      failingCommand: 'node --test regression.test.mjs',
      failingRun: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    },
  };
  for (const input of [
    repair,
    { ...repair, title: 'feat(ci): feature' },
    { ...repair, files: [{ filename: 'docs/guide.md' }] },
    { ...repair, evidence: {} },
  ]) {
    const automatic = publicationPriority(input);
    const declined = publicationPriority({ ...input, noRepairReserve: true });
    assert.equal(declined.automaticPriority, automatic.automaticPriority);
    assert.equal(declined.priority, 'default');
    assert.equal(automatic.priority, input === repair ? 'repair' : 'default');
  }
});

function fixture() {
  const repo = mkdtempSync(path.join(tmpdir(), 'publication-priority-'));
  const git = args => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  const hooks = path.join(repo, 'hooks');
  mkdirSync(hooks);
  git(['init', '-b', 'main']);
  git(['config', 'user.name', 'Publication fixture']);
  git(['config', 'user.email', 'publication@example.invalid']);
  git(['config', 'core.hooksPath', hooks]);
  writeFileSync(path.join(repo, 'base.txt'), 'fixture\n');
  git(['add', '.']);
  git(['commit', '-m', 'fixture base']);
  git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(['checkout', '-b', 'fixture/source']);
  mkdirSync(path.join(repo, '.github/workflows'), { recursive: true });
  mkdirSync(path.join(repo, 'scripts'));
  writeFileSync(
    path.join(repo, '.github/workflows/fixture.yml'),
    'name: fixture\n'
  );
  writeFileSync(path.join(repo, 'scripts/fixture.test.mjs'), '// regression\n');
  git(['add', '.']);
  git(['commit', '-m', 'fix(ci): regression']);
  const files = [
    { filename: '.github/workflows/fixture.yml', status: 'added' },
    { filename: 'scripts/fixture.test.mjs', status: 'added' },
  ];
  const body = path.join(repo, 'body.md');
  writeFileSync(
    body,
    draftBody({
      title: 'fix(ci): regression',
      files,
      summary: 'Fixes the existing regression.',
      failingCommand: 'node --test scripts/fixture.test.mjs',
      failingRun: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    })
  );
  return {
    repo,
    body,
    cleanup: () => rmSync(repo, { recursive: true, force: true }),
  };
}

const ok = stdout => ({ status: 0, stdout, stderr: '' });

const ADMIT = () => ({ allowed: true, count: 0, cap: 20 });

async function publish(extra, refusal, cap = ADMIT, saveIntent = undefined) {
  const f = fixture();
  const calls = [],
    creates = [],
    receipts = [],
    messages = [];
  const execute = (command, args) => {
    calls.push({ command, args });
    if (command === 'python3')
      return {
        status: refusal ? 75 : 0,
        stdout: JSON.stringify({
          allowed: !refusal,
          known: true,
          reason: refusal ?? 'within-capacity',
          used: 14,
          cap: 8,
          producer: 'fixture',
        }),
        stderr: '',
      };
    if (command === 'git') {
      if (args[0] === 'remote')
        return ok('https://github.com/JovieInc/Jovie.git');
      if (args[0] === 'log') return ok('fix(ci): regression');
      if (args[0] === 'branch') return ok('fixture/source');
      if (args[0] === 'ls-remote')
        return ok(`${'c'.repeat(40)}\trefs/heads/fixture/source\n`);
      if (args[0] === 'rev-parse')
        return ok(args[1] === 'HEAD' ? 'c'.repeat(40) : args[1]);
      if (args[0] === 'merge-base') return ok('base');
      if (args[0] === 'show') return ok('// trusted classifier');
    }
    return ok(
      args.includes('--plan') ? JSON.stringify({ applicable: false }) : ''
    );
  };
  try {
    const code = await main(
      ['open', '--repo', f.repo, '--body-file', f.body, ...extra],
      message => messages.push(message),
      {
        execute,
        record: row => receipts.push(row),
        github: (_cwd, args, options) => {
          const file = args[args.indexOf('--body-file') + 1];
          const body = args.includes('--body-file')
            ? readFileSync(file, 'utf8')
            : '';
          creates.push({ args, options, body });
          return ok('https://github.com/JovieInc/Jovie/pull/42');
        },
        cap,
        saveIntent,
      }
    );
    return { code, calls, creates, receipts, messages };
  } finally {
    f.cleanup();
  }
}

test('non-main publication creates only a draft and never arms shipping', async () => {
  const result = await publish(['--base', 'fixture/parent']);
  assert.equal(result.code, 0, result.messages.join('\n'));
  assert.deepEqual(
    result.creates.map(call => call.args[1]),
    ['create', 'edit']
  );
  assert.ok(result.creates[0].args.includes('--draft'));
  assert.ok(result.creates[0].args.includes('fixture/parent'));
});

test('qualified repairs retain automatic reserve selection unless explicitly declined', async () => {
  for (const [extra, priority] of [
    [[], 'repair'],
    [['--no-repair-reserve'], 'default'],
  ]) {
    const result = await publish(extra);
    assert.equal(result.code, 0, result.messages.join('\n'));
    const gate = result.calls.find(call => call.command === 'python3');
    assert.equal(gate.args[gate.args.indexOf('--priority') + 1], priority);
    assert.deepEqual(result.creates[0].options, { once: true, priority });
    const receipt = result.receipts.find(
      row => row.cmd === 'publication-priority'
    );
    assert.deepEqual(receipt, {
      cmd: 'publication-priority',
      automaticPriority: 'repair',
      priority,
      noRepairReserve: extra.length > 0,
    });
    assert.equal(
      result.receipts.find(row => row.cmd === 'wip-admission').priority,
      priority
    );
  }
});

test('opening a ready PR arms squash auto-merge by default', async () => {
  const result = await publish([]);
  assert.equal(result.code, 0, result.messages.join('\n'));
  const commands = result.creates.map(call => call.args);
  assert.deepEqual(
    commands.map(args => args[1]),
    ['create', 'edit', 'merge']
  );
  const [create, , merge] = commands;
  assert.ok(!create.includes('--draft'));
  assert.deepEqual(merge.slice(3, 5), ['--auto', '--squash']);
  assert.equal(merge[1], 'merge');
});

test('the open-PR cap refuses with exit 75 before pr create, ready or auto-merge', async () => {
  const subjects = [];
  const result = await publish([], undefined, subject => {
    subjects.push(subject);
    return {
      allowed: false,
      reason: 'open-pr-cap',
      count: 39,
      cap: 20,
      message: 'open-pr-cap: 39 non-draft open PRs on JovieInc/Jovie (cap 20).',
    };
  });
  assert.equal(result.code, 75, result.messages.join('\n'));
  assert.equal(subjects[0].branch, 'fixture/source');
  assert.deepEqual(result.creates, []);
  assert.match(
    result.messages.join('\n'),
    /DEFER {2}open-pr-cap: 39 non-draft/
  );
  assert.deepEqual(
    result.receipts.find(row => row.cmd === 'open-pr-cap'),
    {
      cmd: 'open-pr-cap',
      allowed: false,
      count: 39,
      cap: 20,
      reason: 'open-pr-cap',
    }
  );
});

const OVER_LANE = () => ({
  allowed: false,
  reason: 'lane-budget',
  count: 9,
  cap: 8,
  message: 'lane-budget: 9 non-draft open PRs in the shared lane (budget 8).',
});

test('pre-PR exit 75 records the intended head without opening it', async () => {
  const records = [];
  const result = await publish(
    ['--linear-key', 'JOV-17772'],
    undefined,
    OVER_LANE,
    async intent => {
      records.push(intent);
      return true;
    }
  );
  assert.equal(result.code, 75);
  assert.deepEqual(result.creates, []);
  assert.equal(records.length, 1);
  assert.equal(records[0].key, 'JOV-17772');
  assert.equal(records[0].sha, 'c'.repeat(40));
  assert.equal(records[0].branch, 'fixture/source');
  assert.equal(records[0].lane, 'ci');
  assert.ok(Number.isSafeInteger(records[0].time));
});

test('backlog refusal saves a parked draft and hosted admission preserves the hold', async () => {
  const flags = ['--park', '--linear-key', 'JOV-18283'];
  const records = [];
  const refused = await publish(flags, 'ci-runner-backlog', ADMIT, async r => {
    records.push(r);
    return true;
  });
  assert.equal(refused.code, 75);
  assert.equal(records[0].parked, true);
  assert.match(records[0].body, /jovie-auto-ready: park/);
  const replay = [
    ...flags,
    '--hosted-draft',
    '--no-push',
    '--expected-head',
    records[0].sha,
  ];
  assert.equal((await publish(replay, undefined, OVER_LANE)).code, 75);
  const result = await publish(replay, undefined, () => ({
    ...ADMIT(),
    mode: 'lane',
  }));
  assert.equal(result.code, 0, result.messages.join('\n'));
  assert.deepEqual(
    result.creates.map(c => c.args[1]),
    ['create', 'edit']
  );
  assert.ok(result.creates[0].args.includes('--draft'));
  assert.match(result.creates[0].body, /jovie-auto-ready: park/);
  assert.doesNotMatch(result.creates[0].body, /on-green/);
});

test('the hosted replay runs admission but leaves the draft for hosted checks', async () => {
  const flags = [
    '--linear-key',
    'JOV-17772',
    '--hosted-draft',
    '--no-push',
    '--expected-head',
    'c'.repeat(40),
  ];
  const result = await publish(flags, undefined, subject => {
    assert.deepEqual(Object.keys(subject), ['files']);
    return { ...ADMIT(), mode: 'lane' };
  });
  const unavailable = await publish(flags, undefined, ADMIT);
  assert.equal(unavailable.code, 75);
  assert.deepEqual(unavailable.creates, []);
  assert.equal(result.code, 0, result.messages.join('\n'));
  assert.deepEqual(
    result.creates.map(c => c.args[1]),
    ['create', 'edit']
  );
  assert.ok(result.creates[0].args.includes('--draft'));
  assert.match(result.creates[0].body, /linear-claim-key: JOV-17772/);
  assert.ok(
    result.receipts.some(row => row.cmd === 'open-pr-cap' && row.allowed)
  );
});

test('a PR held only by the limit opens as a draft that still ships on green', async () => {
  const result = await publish(['--wait-for-lane'], undefined, OVER_LANE);
  assert.equal(result.code, 0, result.messages.join('\n'));
  assert.deepEqual(
    result.creates.map(call => call.args[1]),
    ['create', 'edit'],
    'never marked ready or armed over the limit'
  );
  assert.ok(result.creates[0].args.includes('--draft'));
  const { body } = result.creates[0];
  assert.match(body, /<!-- jovie-auto-ready: on-green -->/);
  assert.doesNotMatch(body, /jovie-auto-ready: park/);
});

test('--wait-for-lane ships at once when the lane has room and never softens a park', async () => {
  const room = await publish(['--wait-for-lane']);
  assert.equal(room.code, 0, room.messages.join('\n'));
  assert.ok(!room.creates[0].args.includes('--draft'));
  assert.equal(room.creates.at(-1).args[1], 'merge');

  const both = await publish(['--wait-for-lane', '--park']);
  assert.equal(both.code, 2);
  assert.deepEqual(both.creates, []);
});

test('a refusal points at --wait-for-lane, not at parking', async () => {
  const result = await publish([], undefined, OVER_LANE);
  assert.equal(result.code, 75);
  assert.match(result.messages.join('\n'), /rerun with --wait-for-lane/);
});

test('parked drafts skip the open-PR cap', async () => {
  const result = await publish(['--park'], undefined, () => {
    throw new Error('a parked draft is not a shipping PR');
  });
  assert.equal(result.code, 0, result.messages.join('\n'));
});

test('parking overrides explicit ready and auto-merge flags', async () => {
  const result = await publish(['--park', '--ready', '--auto-merge']);
  assert.equal(result.code, 0, result.messages.join('\n'));
  assert.deepEqual(
    result.creates.map(call => call.args[1]),
    ['create', 'edit']
  );
  assert.ok(result.creates[0].args.includes('--draft'));
});

test('declining reserve preserves quota and CI refusal without source push or creation', async () => {
  for (const reason of ['github-quota:core', 'ci-runner-backlog']) {
    const result = await publish(['--no-repair-reserve'], reason);
    assert.equal(result.code, 75, result.messages.join('\n'));
    assert.equal(result.creates.length, 0);
    assert.ok(
      !result.calls.some(
        call => call.command === 'git' && call.args[0] === 'push'
      )
    );
    const gate = result.calls.find(call => call.command === 'python3');
    assert.equal(gate.args[gate.args.indexOf('--priority') + 1], 'default');
  }
});

test('no-push remains independent from declining repair reserve', async () => {
  const result = await publish(['--no-push', '--no-repair-reserve']);
  assert.equal(result.code, 0, result.messages.join('\n'));
  assert.ok(
    !result.calls.some(
      call => call.command === 'git' && call.args[0] === 'push'
    )
  );
  assert.equal(result.creates[0].options.priority, 'default');
});

test('the downgrade flag accepts no priority value and cannot request escalation', async () => {
  for (const value of ['repair', 'poll', 'true', 'false']) {
    const result = await publish([`--no-repair-reserve=${value}`]);
    assert.equal(result.code, 2);
    assert.equal(result.creates.length, 0);
    assert.ok(!result.calls.some(call => call.command === 'python3'));
  }
});

test('opening with --draft says a draft is not a hold (JOV-17878)', async () => {
  const notice = /--draft is not a hold.*--park/;
  const draft = await publish(['--draft']);
  assert.equal(draft.code, 0, draft.messages.join('\n'));
  assert.match(draft.messages.join('\n'), notice);
  const parked = await publish(['--draft', '--park']);
  assert.equal(parked.code, 0, parked.messages.join('\n'));
  assert.doesNotMatch(parked.messages.join('\n'), notice);
});
