#!/usr/bin/env node
/**
 * Hermetic `gh` stand-in for merge-group-failure-hold CLI tests.
 * Reads HOLD_TEST_FIXTURE JSON and dispatches by fixture.mode.
 * Kept as a committed Node shim so concurrent CLI cases avoid rewriting
 * per-test bash/Node script bodies (Aff script-contracts wall).
 */
import { appendFileSync, readFileSync } from 'node:fs';

const fixturePath = process.env.HOLD_TEST_FIXTURE;
if (!fixturePath) {
  process.stderr.write('HOLD_TEST_FIXTURE is required\n');
  process.exit(1);
}

const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
const args = process.argv.slice(2);
const mode = fixture.mode ?? 'receipt';
const callsPath = process.env.HOLD_TEST_CALLS;

if (callsPath) {
  appendFileSync(callsPath, `${JSON.stringify(args)}\n`);
}

function failedJobs(id) {
  return [
    {
      id,
      name: 'ci-fast (remaining)',
      conclusion: 'failure',
      steps: [{ name: 'Run structural ci-fast lane', conclusion: 'failure' }],
    },
    {
      id: id + 2,
      name: 'ci-fast',
      conclusion: 'failure',
      steps: [
        {
          name: 'Require every ci-fast lane group to pass',
          conclusion: 'failure',
        },
      ],
    },
    {
      id: id + 1,
      name: 'PR Ready',
      conclusion: 'failure',
      steps: [{ name: 'Evaluate combined-head checks', conclusion: 'failure' }],
    },
  ];
}

function writeJson(value) {
  process.stdout.write(JSON.stringify(value));
}

function prPayload(query) {
  if (fixture.jobs && query.includes('comments('))
    return { comments: { nodes: [] } };
  if (query.includes('timelineItems')) {
    return {
      timelineItems: {
        nodes: fixture.timeline,
        pageInfo: { hasNextPage: false },
      },
    };
  }
  if (mode === 'deny-dequeue') {
    return {
      id: 'PR_42',
      state: 'OPEN',
      headRefOid: fixture.source,
      isInMergeQueue: true,
      mergeQueueEntry: {
        id: 'MQE_42',
        headCommit: { oid: fixture.run.head_sha },
      },
      autoMergeRequest: null,
    };
  }
  return {
    id: 'PR_42',
    state: 'OPEN',
    headRefOid: fixture.source,
    isInMergeQueue: false,
    mergeQueueEntry: null,
    autoMergeRequest: null,
  };
}

function handleGraphql() {
  const query = args.find(arg => arg.startsWith('query=')) || '';
  if (mode === 'deny-dequeue') {
    if (query.includes('dequeuePullRequest')) {
      process.stderr.write('gh: Resource not accessible by integration\n');
      process.exit(1);
    }
    if (query.includes('disablePullRequestAutoMerge')) {
      process.stderr.write(
        "gh: Can't disable auto-merge for this pull request.\n"
      );
      process.exit(1);
    }
  }
  writeJson({ data: { repository: { pullRequest: prPayload(query) } } });
}

function handleInstructionRun() {
  const instructionModes = [
    'annotations',
    'mixed-annotations',
    'paginated-mixed',
    'incomplete-pages',
  ];
  if (instructionModes.includes(fixture.mode)) process.exit(1);
  const prefix =
    'instruction-contracts\tEvaluate repository instruction contracts\t2026-10-03T05:00:00.000Z ';
  const lines =
    fixture.mode === 'informational-log'
      ? ['Observed: CLAUDE.md: 6081 bytes exceeds 6000']
      : [
          fixture.mode === 'raw-log'
            ? '::error::CLAUDE.md: 6081 bytes exceeds 6000'
            : '##[error]CLAUDE.md: 6081 bytes exceeds 6000',
        ];
  if (fixture.mode === 'mixed-log') {
    lines.push(
      '::error::docs/agent-context/RESULTS.md: broken link missing.md'
    );
  }
  if (fixture.mode === 'malformed-log') {
    lines.push('::error file=unknown::unrecognized failure');
  }
  if (fixture.mode === 'empty-error-log') lines.push('##[error]');
  if (fixture.mode !== 'truncated-log') {
    lines.push('##[error]Process completed with exit code 1.');
  }
  process.stdout.write(lines.map(line => prefix + line).join('\n'));
  process.exit(0);
}

function handleInstructionAnnotations() {
  const allowed = [
    'annotations',
    'mixed-annotations',
    'paginated-mixed',
    'incomplete-pages',
  ];
  if (
    !allowed.includes(fixture.mode) ||
    !args[1].includes('/check-runs/29/annotations')
  ) {
    process.exit(1);
  }
  const budget = {
    annotation_level: 'failure',
    message: 'CLAUDE.md: 6081 bytes exceeds 6000',
  };
  const broken = {
    annotation_level: 'failure',
    message: 'docs/agent-context/RESULTS.md: broken link missing.md',
  };
  const page = new URL(`https://example.test/${args[1]}`).searchParams.get(
    'page'
  );
  if (page === '2' && fixture.mode === 'incomplete-pages') process.exit(1);
  if (fixture.mode === 'mixed-annotations') return [budget, broken];
  if (['paginated-mixed', 'incomplete-pages'].includes(fixture.mode)) {
    return page === '2' ? [broken] : Array(100).fill(budget);
  }
  return [
    budget,
    {
      annotation_level: 'failure',
      message: 'Process completed with exit code 1.',
    },
  ];
}

const instructionModes = new Set([
  'annotations',
  'unavailable',
  'missing',
  'raw-log',
  'truncated-log',
  'empty-error-log',
  'mixed-annotations',
  'mixed-log',
  'informational-log',
  'malformed-log',
  'paginated-mixed',
  'incomplete-pages',
]);

if (fixture.jobs && args[1]?.includes('/jobs?')) {
  writeJson({ jobs: fixture.jobs });
  process.exit(0);
}
if (fixture.jobs && args[0] === 'run') {
  const id = args[args.indexOf('--job') + 1];
  process.stdout.write(fixture.logs?.[id] ?? '');
  process.exit(0);
}

if (args[0] === 'run' && instructionModes.has(mode)) {
  handleInstructionRun();
}

if (args[1] === 'graphql') {
  handleGraphql();
  process.exit(0);
}

if (args.includes('POST')) {
  writeJson({});
  process.exit(0);
}

const structuralModes = [
  'receipt',
  'deny-dequeue',
  'ahead-base',
  'ahead-attribution',
  'ahead-success',
  'ahead-failed',
];
if (structuralModes.includes(mode)) {
  const path = 'scripts/hooks/pre-push-gate.test.mjs';
  const base = fixture.run.head_branch.split('-').at(-1);
  if (args[1] === '--allow-escape-sequences' && args[2]?.endsWith('/logs')) {
    process.stdout.write(
      'Structural command 11/20 failed (exit 1). Command: node --test --experimental-test-coverage\n' +
        'AssertionError [ERR_ASSERTION]: 1 !== 2\n' +
        `    at TestContext.<anonymous> (file:///home/runner/work/Jovie/Jovie/${path}:57:10)\n`
    );
    process.exit(0);
  }
  if (args[1]?.includes(`/compare/${base}...`)) {
    const sha = args[1].split('...').at(-1);
    if ([fixture.source, fixture.run.head_sha].includes(sha)) {
      writeJson({
        total_commits: 1,
        merge_base_commit: { sha: base },
        commits: [{ sha }],
        files:
          fixture.inheritedStructural && sha === fixture.source
            ? []
            : [
                {
                  filename: path,
                  status: 'modified',
                  patch:
                    '@@ -57 +57 @@\n-assert.equal(code, 1);\n+assert.equal(code, 2);',
                },
              ],
      });
      process.exit(0);
    }
    if (['receipt', 'deny-dequeue'].includes(mode)) {
      writeJson({ status: 'ahead' });
      process.exit(0);
    }
  }
}

if (
  mode === 'ahead-attribution' ||
  mode === 'ahead-success' ||
  mode === 'ahead-failed'
) {
  if (args[1]?.endsWith('/actions/jobs/11/logs')) {
    process.stdout.write(readFileSync(fixture.currentLog, 'utf8'));
    process.exit(0);
  }
  if (args[1]?.endsWith('/actions/jobs/21/logs')) {
    process.stdout.write(readFileSync(fixture.aheadLog, 'utf8'));
    process.exit(0);
  }
  if (args[1]?.includes('/compare/')) {
    writeJson({ status: fixture.compareStatus ?? 'behind' });
    process.exit(0);
  }
  if (args[1]?.includes('/actions/runs?head_sha=')) {
    writeJson({
      workflow_runs: [
        {
          id: 900,
          workflow_id: 178737329,
          created_at: '2026-10-12T08:43:05Z',
          conclusion: fixture.aheadConclusion ?? 'failure',
        },
      ],
    });
    process.exit(0);
  }
  if (args[1]?.includes('/runs/900/jobs?')) {
    const aheadJobs =
      mode === 'ahead-success'
        ? [
            { id: 21, name: 'ci-fast (remaining)', conclusion: 'success' },
            { id: 23, name: 'Unit Tests (1/4)', conclusion: 'failure' },
            { id: 22, name: 'PR Ready', conclusion: 'failure' },
          ]
        : failedJobs(21);
    writeJson({
      jobs: args[1].includes('page=1') ? aheadJobs : [],
    });
    process.exit(0);
  }
  if (args[1]?.includes('/jobs?')) {
    writeJson({
      jobs: args[1].includes('page=1') ? failedJobs(11) : [],
    });
    process.exit(0);
  }
  if (args[1]?.includes('/statuses')) {
    writeJson([]);
    process.exit(0);
  }
  writeJson(fixture.run);
  process.exit(0);
}

if (mode === 'ahead-base') {
  if (args[1]?.includes('/compare/')) {
    writeJson({ status: fixture.compareStatus });
    process.exit(0);
  }
  if (args[1]?.includes('/actions/runs?head_sha=')) {
    writeJson({
      workflow_runs: [
        {
          workflow_id: 178737329,
          created_at: '2026-10-12T08:43:05Z',
          conclusion: fixture.aheadConclusion,
        },
        {
          workflow_id: 1,
          created_at: '2026-10-12T08:44:05Z',
          conclusion: 'success',
        },
      ],
    });
    process.exit(0);
  }
  if (args[1]?.includes('/jobs?')) {
    writeJson({
      jobs: failedJobs(11),
    });
    process.exit(0);
  }
  if (args[1]?.includes('/statuses')) {
    writeJson([]);
    process.exit(0);
  }
  writeJson(fixture.run);
  process.exit(0);
}

if (
  [
    'annotations',
    'unavailable',
    'missing',
    'raw-log',
    'truncated-log',
    'empty-error-log',
    'mixed-annotations',
    'mixed-log',
    'informational-log',
    'malformed-log',
    'paginated-mixed',
    'incomplete-pages',
  ].includes(mode)
) {
  if (args[1]?.includes('/jobs?')) {
    writeJson({
      jobs: [
        { name: 'PR Ready', conclusion: 'failure' },
        {
          id: 17,
          name: 'CI Risk Classifier',
          conclusion: 'failure',
          check_run_url:
            mode === 'missing'
              ? undefined
              : 'https://api.github.com/repos/JovieInc/Jovie/check-runs/29',
          steps: [
            {
              name: 'Evaluate repository instruction contracts',
              conclusion: 'failure',
            },
          ],
        },
      ],
    });
    process.exit(0);
  }
  if (args[1]?.includes('/annotations')) {
    writeJson(handleInstructionAnnotations());
    process.exit(0);
  }
  if (args[1]?.includes('/compare/')) {
    writeJson({ files: [{ filename: 'README.md' }] });
    process.exit(0);
  }
  if (args[1]?.endsWith('/commits/main')) {
    writeJson({ sha: fixture.main });
    process.exit(0);
  }
  if (args[1]?.includes('/statuses')) {
    writeJson([]);
    process.exit(0);
  }
  writeJson(fixture.run);
  process.exit(0);
}

if (mode === 'deny-dequeue') {
  if (args[1]?.includes('/jobs?')) {
    writeJson({
      jobs: failedJobs(11),
    });
    process.exit(0);
  }
  if (args[1]?.includes('/statuses')) {
    writeJson([]);
    process.exit(0);
  }
  writeJson(fixture.run);
  process.exit(0);
}

// Default receipt mode
if (args[1]?.includes('/jobs?')) {
  writeJson({
    jobs: failedJobs(11),
  });
  process.exit(0);
}
if (args[1]?.includes('/statuses')) {
  writeJson([]);
  process.exit(0);
}
writeJson(fixture.run);
