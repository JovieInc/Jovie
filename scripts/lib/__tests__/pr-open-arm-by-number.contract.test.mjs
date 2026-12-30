import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { draftBody, main } from '../../pr-open.mjs';
import { finalizeStackChildPr } from '../pr-open-stack.mjs';
import {
  fakeDiffRunner,
  localRepo,
  okText,
} from './helpers/pr-open-fixture.mjs';

const metric = 'egress|MB|lower|26|pg_stat_statements|select 1';

function openWith(created) {
  const { repo, cleanup } = localRepo();
  const filename = path.join(repo, 'body.md');
  writeFileSync(
    filename,
    draftBody({ title: 'perf(ci): cheaper', files: [], metric })
  );
  const calls = [];
  const output = [];
  const execute = (command, args) =>
    args[0] === 'log'
      ? okText('perf(ci): cheaper')
      : args[0] === 'branch'
        ? okText('fixture/source')
        : args[0] === 'ls-remote'
          ? okText(`${'c'.repeat(40)}\trefs/heads/fixture/source\n`)
          : fakeDiffRunner(command, args);
  const github = (_cwd, args) => {
    calls.push(args);
    if (args[1] === 'create') return okText(created);
    return okText('');
  };
  return {
    cleanup,
    calls,
    output,
    run: () =>
      main(
        ['open', '--draft', '--repo', repo, '--body-file', filename],
        line => output.push(line),
        {
          github,
          execute,
          cap: () => ({ allowed: true, count: 0, cap: 20 }),
        }
      ),
  };
}

test('after a create, ready, merge and edit receive the number and never a link', async () => {
  const opened = openWith('https://github.com/JovieInc/Jovie/pull/42\n');
  try {
    assert.equal(await opened.run(), 0, opened.output.join('\n'));
    const targeted = opened.calls.filter(args =>
      ['ready', 'merge', 'edit'].includes(args[1])
    );
    assert.deepEqual(
      targeted.map(args => args[1]),
      ['edit', 'ready', 'merge']
    );
    for (const args of targeted) {
      assert.equal(args[2], '42');
      assert.equal(args[args.indexOf('--repo') + 1], 'JovieInc/Jovie');
      assert.equal(
        args.some(part => String(part).includes('github.com')),
        false
      );
    }
  } finally {
    opened.cleanup();
  }
});

test('a created link with no number fails before that link is passed to gh', async () => {
  const opened = openWith('https://github.com/JovieInc/Jovie/pulls');
  try {
    assert.equal(await opened.run(), 1);
    assert.match(opened.output.join('\n'), /no pull number/);
    assert.deepEqual(
      opened.calls.filter(args => ['ready', 'merge', 'edit'].includes(args[1])),
      []
    );
  } finally {
    opened.cleanup();
  }
});

test('a stack child edit receives the number and never the created link', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'stack-arm-'));
  const bodyFile = path.join(dir, 'body.md');
  const calls = [];
  const parent = {
    number: 7,
    title: 'parent',
    body: 'parent body',
    state: 'OPEN',
    isDraft: false,
    baseRefName: 'main',
    headRefName: 'parent-head',
    headRefOid: 'a'.repeat(40),
    url: 'https://github.com/JovieInc/Jovie/pull/7',
    isCrossRepository: false,
    createdAt: '2026-12-23T00:00:00.000Z',
  };
  const child = {
    ...parent,
    number: 42,
    title: 'child',
    body: 'child body',
    isDraft: true,
    baseRefName: 'parent-head',
    headRefName: 'child-head',
    headRefOid: 'b'.repeat(40),
    url: 'https://github.com/JovieInc/Jovie/pull/42',
  };
  const github = (_cwd, args) => {
    calls.push(args);
    if (args[1] === 'view' && args[2] === '7')
      return okText(JSON.stringify(parent));
    if (args[1] === 'view' && args[2] === '42')
      return okText(JSON.stringify(child));
    if (String(args[1]).includes('/pulls?'))
      return okText(JSON.stringify([parent]));
    if (args[0] === 'api' && String(args[1]).includes('/pulls/'))
      return okText('null');
    if (args[0] === 'api') return okText(JSON.stringify({ number: 1 }));
    return okText('');
  };
  try {
    assert.equal(
      finalizeStackChildPr(
        github,
        dir,
        { stackOn: 7 },
        {
          body: 'child body',
          bodyFile,
          url: 'https://github.com/JovieInc/Jovie/pull/42',
        }
      ),
      0
    );
    // JOV-17568: linked by number, before the edit that starts its checks.
    const link = calls.findIndex(args => args.includes('POST'));
    assert.deepEqual(calls[link].slice(-4), [
      '-F',
      'pull_requests[]=7',
      '-F',
      'pull_requests[]=42',
    ]);
    assert.ok(link < calls.findIndex(args => args[1] === 'edit'));
    const edits = calls.filter(args => args[1] === 'edit');
    assert.equal(edits.length, 1);
    assert.equal(edits[0][2], '42');
    assert.equal(edits[0][edits[0].indexOf('--repo') + 1], 'JovieInc/Jovie');
    assert.equal(
      edits[0].some(part => String(part).includes('github.com')),
      false
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
