import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { runBiomeOnRepoProbes } from '../biome-repo-probe.mjs';
import { formatBiomeJson } from '../format-biome-json.mjs';
import {
  PRODUCER_EMAIL,
  PRODUCER_NAME,
} from '../shipping-slo-snapshot-retire.mjs';

const root = resolve(import.meta.dirname, '../../..');
const workflow =
  /** @type {{ jobs: { measure: { steps: { name: string, run: string }[] } } }} */ (
    load(
      readFileSync(resolve(root, '.github/workflows/shipping-slo.yml'), 'utf8')
    )
  );
const step = workflow.jobs.measure.steps.find(
  step => step.name === 'Open latest snapshot PR'
);

it('refreshes the snapshot family using main history and preserves the SLO baseline', () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'shipping-slo-refresh-'));
  const run = (file, args) => {
    const result = spawnSync(file, args, { cwd: dir, encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    return result;
  };
  try {
    mkdirSync(resolve(dir, 'scripts'));
    mkdirSync(resolve(dir, 'docs/metrics'), { recursive: true });
    for (const file of ['shipping-slo-report.mjs', 'review-escapes.mjs'])
      copyFileSync(
        resolve(root, 'scripts', file),
        resolve(dir, 'scripts', file)
      );
    symlinkSync(resolve(root, 'scripts/lib'), resolve(dir, 'scripts/lib'));
    for (const file of ['shipping-slo-baseline.json', 'stage-manifest.json'])
      copyFileSync(
        resolve(root, 'docs/metrics', file),
        resolve(dir, 'docs/metrics', file)
      );
    const baselinePath = resolve(
      dir,
      'docs/metrics/shipping-slo-baseline.json'
    );
    const before = readFileSync(baselinePath, 'utf8');
    run('git', ['init', '-q', '-b', 'main']);
    run('git', [
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '--allow-empty',
      '-qm',
      'feat: main snapshot fixture (#1234)',
    ]);
    run('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
    run('git', ['checkout', '-q', '--orphan', 'old-pr']);
    run('git', [
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '--allow-empty',
      '-qm',
      'stale PR',
    ]);
    const collectedAt = new Date().toISOString();
    writeFileSync(
      resolve(dir, 'raw.json'),
      JSON.stringify({
        collectedAt,
        runs: {},
        mergedPrs: [],
        stages: {},
        manualJumpReceipts: [
          { observedAt: collectedAt, jumps: [{ entryId: 'entry-1' }] },
        ],
      })
    );
    run(process.execPath, [
      'scripts/shipping-slo-report.mjs',
      'refresh-latest',
      '--input',
      'raw.json',
    ]);
    const read = name =>
      JSON.parse(
        readFileSync(resolve(dir, `docs/metrics/${name}-latest.json`), 'utf8')
      );
    expect(read('review-escapes').mergedPrs).toBe(1);
    expect(read('shipping-slo').escapes.mergedPrs).toBe(1);
    expect(read('shipping-slo').manualQueueJumps).toEqual({
      manual_queue_jumps_per_hour: 1,
      peakHourlyCount24h: 1,
    });
    expect(read('shipping-slo').regressions).toContain(
      'manual_queue_jumps_per_hour'
    );
    const generatedAt = read('shipping-slo').at;
    expect(Date.parse(generatedAt)).toBeGreaterThanOrEqual(
      Date.parse(collectedAt)
    );
    expect(read('blog-publish-latency').generatedAt).toBe(collectedAt);
    expect(read('stage-timings').generatedAt).toBe(generatedAt);
    expect(readFileSync(baselinePath, 'utf8')).toBe(before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const PRODUCER_COMMIT = {
  authors: [
    {
      name: PRODUCER_NAME,
      email: PRODUCER_EMAIL,
      login: 'github-actions[bot]',
    },
  ],
};

function snapshotPr(overrides) {
  return {
    number: 11,
    author: { login: 'app/jovie-bot' },
    headRefName: 'bot/shipping-slo-snapshot-100-1',
    labels: [],
    body: 'Refs JOV-6783.',
    commits: [PRODUCER_COMMIT],
    ...overrides,
  };
}

/**
 * @param {number} lines
 * @param {boolean | {
 *   unchanged?: boolean,
 *   prs?: object[],
 *   createFail?: boolean,
 *   closeFail?: boolean,
 *   expectStatus?: number,
 * }} [unchangedOrOptions]
 */
function publishSnapshot(lines, unchangedOrOptions = false) {
  const options =
    unchangedOrOptions === true || unchangedOrOptions === false
      ? { unchanged: unchangedOrOptions === true }
      : unchangedOrOptions;
  const dir = mkdtempSync(resolve(tmpdir(), 'shipping-slo-snapshot-'));
  const calls = resolve(dir, 'calls.jsonl');
  const stub = `#!/usr/bin/env node
import { appendFileSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
const tool = basename(process.argv[1]);
const args = process.argv.slice(2);
appendFileSync(process.env.SNAPSHOT_CALLS, JSON.stringify({ tool, args }) + '\\n');
const prs = JSON.parse(process.env.SNAPSHOT_PRS || '[]');
if (tool === 'git' && args[0] === 'diff') {
  if (args.includes('--quiet')) process.exit(process.env.SNAPSHOT_UNCHANGED === 'true' ? 0 : 1);
  process.stdout.write(process.env.SNAPSHOT_LINES + '\\t0\\tdocs/metrics/shipping-slo-latest.json\\n');
}
if (tool !== 'gh' || args[0] !== 'pr') process.exit(0);
if (args[1] === 'list') {
  process.stdout.write(JSON.stringify(prs.map(pr => ({
    number: pr.number,
    author: pr.author,
    headRefName: pr.headRefName,
  }))) + '\\n');
}
if (args[1] === 'view') {
  if (/^\\d+$/.test(args[2] || '')) {
    const pr = prs.find(row => String(row.number) === args[2]);
    process.stdout.write(JSON.stringify(pr || {}) + '\\n');
  } else {
    process.stdout.write('25827\\n');
  }
}
if (args[1] === 'create') {
  if (process.env.SNAPSHOT_CREATE_FAIL === 'true') process.exit(1);
  process.stdout.write('https://github.com/JovieInc/Jovie/pull/25827\\n');
}
if (args[1] === 'close') {
  if (process.env.SNAPSHOT_CLOSE_FAIL === 'true') process.exit(1);
  process.stdout.write('closed\\n');
}
`;
  try {
    for (const tool of ['git', 'gh', 'python3']) {
      writeFileSync(resolve(dir, tool), stub, { mode: 0o755 });
    }
    const values = {
      'github.run_id': '123',
      'github.run_attempt': '1',
      'github.repository': 'JovieInc/Jovie',
      'github.server_url': 'https://github.com',
    };
    const script = step.run.replace(/\$\{\{ (.*?) \}\}/g, (_, key) => {
      if (!(key in values))
        throw new Error(`Unexpected workflow expression: ${key}`);
      return values[key];
    });
    const result = spawnSync('bash', ['-c', script], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}${delimiter}${process.env.PATH}`,
        GH_TOKEN: 'fixture-token',
        SNAPSHOT_CALLS: calls,
        SNAPSHOT_LINES: String(lines),
        SNAPSHOT_UNCHANGED: String(options.unchanged === true),
        SNAPSHOT_PRS: JSON.stringify(options.prs ?? []),
        SNAPSHOT_CREATE_FAIL: String(options.createFail === true),
        SNAPSHOT_CLOSE_FAIL: String(options.closeFail === true),
        JOVIE_API_STATE_DIR: dir,
      },
    });
    if (options.expectStatus === undefined)
      expect(result.status, result.stderr).toBe(0);
    const recorded = readFileSync(calls, 'utf8').trim();
    return {
      calls: recorded ? recorded.split('\n').map(row => JSON.parse(row)) : [],
      status: result.status,
      stderr: result.stderr,
      stdout: result.stdout,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function closes(calls) {
  return calls.filter(call => call.tool === 'gh' && call.args[1] === 'close');
}

function closeComment(call) {
  return call.args[call.args.indexOf('--comment') + 1];
}

describe('shipping SLO snapshot PR publication', () => {
  const replacement = 'https://github.com/JovieInc/Jovie/pull/25827';
  const openSnapshots = [
    snapshotPr({ number: 11 }),
    snapshotPr({
      number: 12,
      headRefName: 'bot/shipping-slo-snapshot-123-1',
    }),
  ];

  it('uses the producer git identity the retire check accepts', () => {
    expect(step.run).toContain(`git config user.name "${PRODUCER_NAME}"`);
    expect(step.run).toContain(`git config user.email "${PRODUCER_EMAIL}"`);
  });

  it.each([300, 1501])(
    'publishes a %i-line data refresh with explicit policy and changelog decisions',
    lines => {
      const { calls } = publishSnapshot(lines, { prs: openSnapshots });
      const creations = calls.filter(
        call => call.tool === 'gh' && call.args[1] === 'create'
      );
      expect(creations).toHaveLength(1);
      const args = creations[0].args;
      const labels = args.flatMap((arg, i) =>
        arg === '--label' ? [args[i + 1]] : []
      );
      expect(labels).toContain('data-exception');
      expect(labels.includes('big-pr')).toBe(lines > 1500);
      const body = args[args.indexOf('--body') + 1];
      const decisions = [
        ...body.matchAll(/<!-- customer-changelog\/v1 (.*?) -->/g),
      ];
      expect(decisions).toHaveLength(1);
      expect(JSON.parse(decisions[0][1])).toEqual({ releaseWorthy: false });
      expect(body).toContain(
        'https://github.com/JovieInc/Jovie/actions/runs/123'
      );
      const retired = closes(calls);
      expect(retired.map(call => call.args[2])).toEqual(['11']);
      expect(closeComment(retired[0])).toBe(
        `Superseded by ${replacement} from shipping-slo run 123.`
      );
      expect(retired[0].args).not.toContain('--delete-branch');
      expect(calls.findIndex(call => call.args[1] === 'close')).toBeGreaterThan(
        calls.findIndex(call => call.args[1] === 'create')
      );
    }
  );

  it('closes every older snapshot when more than one is open', () => {
    const { calls } = publishSnapshot(0, {
      unchanged: true,
      prs: [
        snapshotPr({
          number: 10,
          headRefName: 'bot/shipping-slo-snapshot-90-1',
        }),
        snapshotPr({ number: 11 }),
      ],
    });
    expect(closes(calls).map(call => call.args[2])).toEqual(['10', '11']);
    for (const call of closes(calls)) {
      expect(closeComment(call)).toBe(
        'main already has this shipping-SLO snapshot from run 123.'
      );
      expect(call.args).not.toContain('--delete-branch');
    }
  });

  it('closes an older snapshot when the generated snapshots are unchanged', () => {
    const { calls } = publishSnapshot(0, {
      unchanged: true,
      prs: [snapshotPr({ number: 11 })],
    });
    expect(
      calls.some(call => call.tool === 'gh' && call.args[1] === 'create')
    ).toBe(false);
    expect(
      calls.some(call => call.tool === 'git' && call.args[0] === 'push')
    ).toBe(false);
    const retired = closes(calls);
    expect(retired).toHaveLength(1);
    expect(closeComment(retired[0])).toBe(
      'main already has this shipping-SLO snapshot from run 123.'
    );
    expect(retired[0].args).not.toContain('--delete-branch');
  });

  it('closes nothing when creating the replacement PR fails', () => {
    const result = publishSnapshot(300, {
      prs: [snapshotPr({ number: 20 })],
      createFail: true,
      expectStatus: 1,
    });
    expect(result.status).not.toBe(0);
    expect(closes(result.calls)).toHaveLength(0);
  });

  it('leaves a lookalike branch, another author, and a newer run open', () => {
    const { calls } = publishSnapshot(0, {
      unchanged: true,
      prs: [
        snapshotPr({
          number: 13,
          headRefName: 'bot/shipping-slo-snapshot-extra',
        }),
        snapshotPr({
          number: 14,
          author: { login: 'itstimwhite' },
        }),
        snapshotPr({
          number: 17,
          headRefName: 'bot/shipping-slo-snapshot-999-1',
        }),
      ],
    });
    expect(closes(calls)).toHaveLength(0);
  });

  it('skips a held or parked snapshot and says so', () => {
    const result = publishSnapshot(0, {
      unchanged: true,
      prs: [
        snapshotPr({ number: 15, labels: [{ name: 'hold' }] }),
        snapshotPr({
          number: 16,
          body: 'Refs JOV-6783.\n<!-- jovie-auto-ready: park -->',
        }),
      ],
    });
    expect(closes(result.calls)).toHaveLength(0);
    expect(result.stderr).toContain(
      'snapshot-retire: skipping #15: hold or park marker.'
    );
    expect(result.stderr).toContain(
      'snapshot-retire: skipping #16: hold or park marker.'
    );
  });

  it('skips a snapshot that has a commit the producer did not make', () => {
    const result = publishSnapshot(0, {
      unchanged: true,
      prs: [
        snapshotPr({
          number: 18,
          commits: [
            PRODUCER_COMMIT,
            {
              authors: [
                { name: 'someone', email: 's@example.com', login: 'someone' },
              ],
            },
          ],
        }),
      ],
    });
    expect(closes(result.calls)).toHaveLength(0);
    expect(result.stderr).toContain(
      'snapshot-retire: skipping #18: a commit was not made by the producer.'
    );
  });

  it('does not fail the snapshot when a close fails', () => {
    const result = publishSnapshot(0, {
      unchanged: true,
      prs: [snapshotPr({ number: 19 })],
      closeFail: true,
    });
    expect(result.status).toBe(0);
    expect(closes(result.calls)).toHaveLength(1);
    expect(closes(result.calls)[0].args).not.toContain('--delete-branch');
    expect(result.stderr).toContain(
      'snapshot-retire: could not close #19; leaving it open.'
    );
  });

  it('writes merge-queue-speed JSON in the shape Biome accepts', () => {
    const writer = readFileSync(
      resolve(root, 'scripts/merge-queue-speed.mjs'),
      'utf8'
    );
    expect(writer).toContain('writeFileSync(out, formatBiomeJson(summary))');
    const committed = readFileSync(
      resolve(root, 'docs/metrics/merge-queue-speed-latest.json'),
      'utf8'
    );
    expect(formatBiomeJson(JSON.parse(committed))).toBe(committed);
    const generated = formatBiomeJson({
      unobserved: ['Fork PR Gate'],
      top: [{ checks: ['ci-fast (typecheck)'], groups: 1 }],
    });
    expect(generated).toContain('"unobserved": ["Fork PR Gate"]');
    expect(generated).toContain('"checks": ["ci-fast (typecheck)"]');
    expect(generated).not.toMatch(/"checks": \[\n/);
    for (const [name, text] of [
      ['committed.json', committed],
      ['generated.json', generated],
    ]) {
      const result = runBiomeOnRepoProbes(root, [{ name, text }]);
      expect(result.status, result.stderr || result.stdout).toBe(0);
    }
  });
});

describe('Company data-exception integration', () => {
  const company =
    /** @type {{ on: { pull_request: { types: string[] } }, jobs: { 'company-guards': { steps: { name?: string, env?: Record<string, string> }[] } } }} */ (
      load(
        readFileSync(
          resolve(root, '.github/workflows/company-guards.yml'),
          'utf8'
        )
      )
    );

  it('supplies native PR labels to the pinned guard', () => {
    const guard = company.jobs['company-guards'].steps.find(
      step => step.name === 'Run guards'
    );
    expect(guard.env.PR_LABELS).toBe(
      '${{ toJSON(github.event.pull_request.labels.*.name) }}'
    );
  });

  it('revalidates the exception when labels are added or removed', () => {
    expect(company.on.pull_request.types).toEqual(
      expect.arrayContaining([
        'opened',
        'synchronize',
        'reopened',
        'labeled',
        'unlabeled',
      ])
    );
  });
});
