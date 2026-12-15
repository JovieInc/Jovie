import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from './lib/child-process.mjs';
import { deriveEvidence, draftBody, main } from './pr-open.mjs';

const metric = 'egress|MB|lower|26|pg_stat_statements|select 1';
const ok = data => ({ status: 0, stdout: JSON.stringify(data), stderr: '' });
const targetPr = (number, overrides = {}) => ({
  number,
  title: 'chore: target PR',
  body: 'Original target body',
  labels: [],
  headRefName: 'target-branch',
  ...overrides,
});

function localRepo() {
  const repo = mkdtempSync(path.join(tmpdir(), 'pr-open-evidence-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  git('init');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git(
    '-c',
    'core.hooksPath=/dev/null',
    'commit',
    '--allow-empty',
    '-m',
    'base'
  );
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return {
    repo,
    cleanup: () => rmSync(repo, { recursive: true, force: true }),
  };
}

test('derives last failed CI URL and measured before-value from PR or linked issue', async () => {
  const body = draftBody({
    title: 'perf(ci): x',
    files: [],
    metric,
    summary: 's',
  });
  const pr = targetPr(42, {
    body,
    headRefName: 'agent/fix&branch',
    closingIssuesReferences: [{ number: 8 }],
  });
  const calls = [];
  const github = (_cwd, args) => {
    calls.push(args);
    if (args[0] === 'issue') return ok({ body });
    return ok({
      workflow_runs: [
        {
          path: '.github/workflows/ci.yml',
          event: 'pull_request',
          created_at: '2026-10-30T20:00:00Z',
          html_url: 'https://github.com/JovieInc/Jovie/actions/runs/10',
        },
        {
          path: '.github/workflows/ci.yml',
          event: 'schedule',
          created_at: '2026-10-31T20:00:00Z',
          html_url: 'https://github.com/JovieInc/Jovie/actions/runs/11',
        },
        {
          path: '.github/workflows/source-validation.yml@refs/heads/main',
          event: 'pull_request_target',
          created_at: '2026-10-31T18:00:00Z',
          html_url: 'https://github.com/JovieInc/Jovie/actions/runs/12',
        },
        {
          name: 'CI',
          path: '.github/workflows/nightly.yml',
          event: 'push',
          created_at: '2026-10-31T20:00:00Z',
          html_url: 'https://github.com/JovieInc/Jovie/actions/runs/13',
        },
      ],
    });
  };
  for (const p of [pr, { ...pr, body: 'Fixes #8' }]) {
    calls.length = 0;
    const found = await deriveEvidence('.', p, github);
    assert.equal(found.metric, metric);
    assert.equal(
      found.failingRun,
      'https://github.com/JovieInc/Jovie/actions/runs/12'
    );
    assert.deepEqual(
      calls.filter(([command]) => command !== 'issue'),
      [
        [
          'api',
          'repos/JovieInc/Jovie/actions/runs?branch=agent%2Ffix%26branch&status=failure&per_page=100&exclude_pull_requests=true',
        ],
      ]
    );
  }
  assert.deepEqual(
    await deriveEvidence(
      '.',
      { ...pr, body: 'https://github.com/JovieInc/Jovie/pull/99' },
      github
    ),
    {}
  );
});

test('explicit failing-run evidence skips the REST lookup after metric discovery', async () => {
  const failingRun = 'https://github.com/JovieInc/Jovie/actions/runs/15';
  const pr = targetPr(42, {
    title: 'fix(ci): x',
    closingIssuesReferences: [{ number: 8 }],
  });
  const calls = [];
  const output = [];
  const { repo, cleanup } = localRepo();
  try {
    const status = await main(
      [
        'draft',
        '--repo',
        repo,
        '--failing-run',
        failingRun,
        '--failing-command',
        'pnpm test',
        '--blast-radius-proof',
        'pnpm test',
      ],
      line => output.push(line),
      {
        github: (_cwd, args) => {
          calls.push(args[0]);
          if (args[0] === 'pr') return ok(pr);
          return ok({
            body: draftBody({ title: pr.title, files: [], metric }),
          });
        },
      }
    );
    assert.equal(status, 0, output.join('\n'));
    assert.deepEqual(calls, ['pr', 'issue']);
    assert.ok(output.join('\n').includes(failingRun));
  } finally {
    cleanup();
  }
});

test('a deferred run lookup exits 75 instead of reporting missing evidence', async () => {
  const { repo, cleanup } = localRepo();
  try {
    for (const status of [75, 0]) {
      const output = [];
      const diagnostics = [];
      const result = await main(
        ['draft', '--repo', repo, '--blast-radius-proof', 'pnpm test'],
        line => output.push(line),
        {
          diagnose: line => diagnostics.push(line),
          github: (_cwd, args) => {
            if (args[0] === 'pr') return ok(targetPr(42));
            return status === 75
              ? { status, stdout: '', stderr: 'github-quota-deferred' }
              : ok({ workflow_runs: [] });
          },
        }
      );
      assert.equal(result, status, output.join('\n'));
      assert.equal(diagnostics.length, 0);
      assert.equal(output[0].startsWith('DEFER  '), status === 75);
    }
  } finally {
    cleanup();
  }
});
