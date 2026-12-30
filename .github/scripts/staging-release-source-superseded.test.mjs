import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, test } from 'node:test';
import {
  ciId,
  fixture,
  repository,
  sha,
  stageId,
} from './staging-release-source.fixture.mjs';
import {
  describeReleaseSource,
  formatLagGuardFailure,
  mergeSupersededCatchUp,
  runStagingReleaseSource,
} from './staging-release-source.mjs';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

test('formatLagGuardFailure preserves error and string causes', () => {
  assert.match(
    formatLagGuardFailure(new Error('lags main for 90m')),
    /production lag guard: lags main/
  );
  assert.equal(formatLagGuardFailure('quota'), 'production lag guard: quota');
});

test('mergeSupersededCatchUp keeps promotable rebound and ignores other shapes', () => {
  const pending = {
    eligible: false,
    outcome: 'superseded',
    sha,
    ci: { id: ciId, run_attempt: 2 },
  };
  const rebound = {
    eligible: true,
    outcome: 'deployed',
    sha: 'b'.repeat(40),
    ci: { id: ciId, run_attempt: 2 },
    catchUp: { fromSha: sha, toSha: 'b'.repeat(40), stagingRunId: 9001 },
  };
  assert.equal(mergeSupersededCatchUp(pending, rebound), rebound);
  assert.equal(mergeSupersededCatchUp(pending, null), pending);
  const alreadyEligible = { ...pending, eligible: true };
  assert.equal(
    mergeSupersededCatchUp(alreadyEligible, rebound),
    alreadyEligible
  );
});

test('describeReleaseSource documents superseded catch-up rebound', () => {
  const f = fixture();
  const successor = 'b'.repeat(40);
  assert.match(
    describeReleaseSource(
      {
        eligible: true,
        outcome: 'deployed',
        sha: successor,
        ci: { id: ciId, run_attempt: 2 },
        catchUp: {
          fromSha: sha,
          toSha: successor,
          reason: 'production lacks 2 commit(s)',
          stagingRunId: 9001,
        },
      },
      f.trigger
    ),
    /finished as superseded.*production rebound to deployed/
  );
});

function supersededTransportFixture({
  routes: routeExtras = {},
  liveSha,
  curlJson,
}) {
  const f = fixture();
  f.completion.outcome = 'superseded';
  f.artifacts.pop();
  f.routes[
    `repos/${repository}/actions/runs/${stageId}/artifacts?per_page=100`
  ].total_count = 1;
  const root = mkdtempSync(join(tmpdir(), 'staging-superseded-source-'));
  roots.push(root);
  const event = join(root, 'event.json');
  const output = join(root, 'output');
  writeFileSync(event, JSON.stringify({ workflow_run: f.trigger }));
  const data = join(root, 'routes.json');
  const routes = {
    ...f.routes,
    [`repos/${repository}/git/ref/heads/main`]: {
      object: { sha: liveSha ?? sha },
    },
    [`repos/${repository}/actions/workflows/staging-controller.yml/runs?branch=main&event=workflow_run&status=completed&per_page=40`]:
      { workflow_runs: [] },
    ...routeExtras,
  };
  if (liveSha && liveSha !== sha) {
    routes[`repos/${repository}/compare/${liveSha}...${sha}`] = {
      ahead_by: 2,
      status: 'ahead',
      commits: [{ commit: { committer: { date: '2026-12-29T00:00:00Z' } } }],
    };
  } else {
    routes[`repos/${repository}/compare/${liveSha ?? sha}...${sha}`] = {
      ahead_by: 0,
      commits: [],
    };
  }
  writeFileSync(data, JSON.stringify(routes));
  writeFileSync(
    join(root, 'staging-completion.json'),
    JSON.stringify(f.completion)
  );
  execFileSync(
    'zip',
    ['-q', join(root, '101.zip'), 'staging-completion.json'],
    { cwd: root }
  );
  const gh = join(root, 'gh');
  writeFileSync(
    gh,
    `#!/usr/bin/env node\nconst fs=require('node:fs');const route=process.argv[3];if(process.env.FAIL_SOURCE_TRANSPORT)process.exit(1);const id=route.endsWith("/zip")?route.split("/").at(-2):null;process.stdout.write(id?fs.readFileSync(${JSON.stringify(root)}+'/'+id+'.zip'):JSON.stringify(JSON.parse(fs.readFileSync(${JSON.stringify(data)},'utf8'))[route]));\n`
  );
  chmodSync(gh, 0o755);
  const curl = join(root, 'curl');
  writeFileSync(
    curl,
    `#!/bin/sh\ncat <<'EOF'\n${JSON.stringify(curlJson ?? { commitSha: liveSha ?? sha })}\nEOF\n`
  );
  chmodSync(curl, 0o755);
  return {
    env: {
      ...process.env,
      GITHUB_EVENT_PATH: event,
      GITHUB_REPOSITORY: repository,
      GITHUB_OUTPUT: output,
      RUNNER_TEMP: root,
      PATH: `${root}${delimiter}${process.env.PATH}`,
    },
    output,
    f,
  };
}

test('superseded skip throws when production exceeds the minute lag cap', () => {
  const live = 'a'.repeat(40);
  const previousPath = process.env.PATH;
  const { env } = supersededTransportFixture({
    liveSha: live,
    curlJson: { commitSha: live },
    routes: {
      [`repos/${repository}/git/ref/heads/main`]: { object: { sha } },
      [`repos/${repository}/compare/${live}...${sha}`]: {
        ahead_by: 2,
        commits: [
          {
            commit: {
              committer: { date: '2026-12-28T00:00:00Z' },
            },
          },
        ],
      },
    },
  });
  process.env.PATH = env.PATH;
  try {
    assert.throws(
      () =>
        runStagingReleaseSource({
          ...env,
          MAX_LAG_MINUTES: '30',
          PRODUCTION_MAX_LAG_MINUTES: '9999',
        }),
      /production lag guard:/
    );
  } finally {
    process.env.PATH = previousPath;
  }
});

test('superseded promotion runs catch-up then minute lag guard before skipping', () => {
  const previousPath = process.env.PATH;
  const { env, output } = supersededTransportFixture({});
  process.env.PATH = env.PATH;
  try {
    const result = runStagingReleaseSource(env);
    assert.equal(result.eligible, false);
    assert.equal(result.outcome, 'superseded');
    const lines = Object.fromEntries(
      readFileSync(output, 'utf8')
        .trim()
        .split('\n')
        .map(line => {
          const n = line.indexOf('=');
          return [line.slice(0, n), line.slice(n + 1)];
        })
    );
    assert.equal(lines.eligible, 'false');
  } finally {
    process.env.PATH = previousPath;
  }
});

test('superseded skip honors MAX_LAG_MINUTES when promotion stays ineligible', () => {
  const previousPath = process.env.PATH;
  const { env, output } = supersededTransportFixture({});
  process.env.PATH = env.PATH;
  try {
    runStagingReleaseSource({ ...env, MAX_LAG_MINUTES: '180' });
    const lines = Object.fromEntries(
      readFileSync(output, 'utf8')
        .trim()
        .split('\n')
        .map(line => {
          const n = line.indexOf('=');
          return [line.slice(0, n), line.slice(n + 1)];
        })
    );
    assert.equal(lines.eligible, 'false');
  } finally {
    process.env.PATH = previousPath;
  }
});
