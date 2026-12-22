import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  fakeDiffRunner,
  localRepo,
  okText,
} from './lib/__tests__/helpers/pr-open-fixture.mjs';
import { draftBody, main } from './pr-open.mjs';

// pr-admission.tla.ts probe pr-open-no-recheck: two publications both pass the
// admission read, then both create. The later PR on the key closes itself.
const metric = 'egress|MB|lower|26|pg_stat_statements|select 1';

test('open closes its own PR when a racing publication took the same key first', async () => {
  const { repo, cleanup } = localRepo();
  const filename = path.join(repo, 'body.md');
  writeFileSync(
    filename,
    draftBody({ title: 'perf(ci): cheaper', files: [], metric })
  );
  try {
    const calls = [];
    const execute = (command, args) => {
      if (command === 'python3' && args[1] === 'recheck') {
        calls.push(args);
        return {
          status: 3,
          stdout: `${JSON.stringify({ known: true, duplicate: true, duplicateOf: 41 })}\n`,
          stderr: '',
        };
      }
      return args[0] === 'log'
        ? okText('perf(ci): cheaper')
        : args[0] === 'branch'
          ? okText('fixture/jov-1-source')
          : args[0] === 'ls-remote'
            ? okText(`${'c'.repeat(40)}\trefs/heads/fixture/jov-1-source\n`)
            : fakeDiffRunner(command, args);
    };
    const closed = [];
    const github = (_cwd, args) => {
      if (args[1] === 'create')
        return okText('https://github.com/JovieInc/Jovie/pull/42');
      if (args[1] === 'close') closed.push(args);
      return okText('');
    };
    const status = await main(
      ['open', '--repo', repo, '--body-file', filename],
      () => {},
      { github, execute, cap: () => ({ allowed: true, count: 0, cap: 20 }) }
    );
    assert.equal(calls.length, 1, 'the new PR is rechecked once');
    assert.equal(status, 3);
    assert.ok(closed.some(args => args.includes('42')));
  } finally {
    cleanup();
  }
});
