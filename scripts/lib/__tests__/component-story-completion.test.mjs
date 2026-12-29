import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { verifiedStoryCacheKey } from '../component-story-completion.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
const root = resolve(import.meta.dirname, '../../..');
const certificate = load(
  readFileSync(
    join(root, '.github/workflows/component-certificate.yml'),
    'utf8'
  )
);
const job = certificate.jobs.certify;
const steps = job.steps;
const admission = certificate.jobs.failed_capture;
const fixtureRoots = [];
afterEach(() => {
  for (const root of fixtureRoots.splice(0))
    rmSync(root, { recursive: true, force: true });
});
const allowed = (condition, github, result = 'skipped', cancelled = false) =>
  Function(
    'github',
    'contains',
    'fromJSON',
    'needs',
    'cancelled',
    `return (${condition});`
  )(
    github,
    (values, value) => values.includes(value),
    JSON.parse,
    { failed_capture: { result } },
    () => cancelled
  );

function failedCapture() {
  const repository = { id: 42, full_name: 'JovieInc/Jovie' };
  const run = {
    id: 43580738007,
    run_attempt: 1,
    workflow_id: 123,
    name: 'Visual & A11y Tests',
    path: '.github/workflows/visual-a11y.yml',
    status: 'completed',
    conclusion: 'failure',
    event: 'push',
    head_branch: 'main',
    head_sha: 'b'.repeat(40),
    repository: { ...repository },
    head_repository: { ...repository },
  };
  const context = {
    repository: repository.full_name,
    ref: 'refs/heads/main',
    eventName: 'workflow_run',
    event: { repository, workflow_run: run },
  };
  const child = {
    id: 132407555786,
    run_id: run.id,
    run_attempt: run.run_attempt,
    head_sha: run.head_sha,
    head_branch: 'main',
    name: 'Component Story Evidence',
    status: 'completed',
    conclusion: 'success',
  };
  const jobs = [
    child,
    {
      ...child,
      id: child.id + 1,
      name: 'Storybook A11y Checks (11/16)',
      conclusion: 'failure',
    },
  ];
  const github = { ...context, event_name: context.eventName };
  return { context, run, child, jobs, github };
}

describe('failed visual workflow notification protocol', () => {
  it('hashes the same hydrated assets before planning, merging and checking capture bindings', () => {
    const visual = load(
      readFileSync(join(root, '.github/workflows/visual-a11y.yml'), 'utf8')
    ).jobs;
    const setup = load(
      readFileSync(
        join(root, '.github/actions/setup-playwright/action.yml'),
        'utf8'
      )
    );
    const pull = './.github/actions/lfs-pull';
    const products = setup.runs.steps.find(
      step => step.uses === pull && step.if.includes('product_screenshots')
    );
    expect(setup.inputs.product_screenshots.default).toBe('true');
    const capture = visual['story-evidence-capture'].steps;
    expect(
      capture.find(step => step.uses === './.github/actions/setup-playwright')
        .with?.product_screenshots
    ).toBeUndefined();
    for (const [stage, name] of [
      [visual['story-evidence-plan'], 'Plan shards'],
      [visual['component-story-evidence'], 'Merge story evidence'],
      [admission, 'Require current capture bindings'],
      [job, 'Build the certificate report'],
    ]) {
      const hydrate = stage.steps.findIndex(
        step =>
          step.uses === pull && step.with.include === products.with.include
      );
      expect(hydrate, name).toBeGreaterThan(-1);
      expect(hydrate).toBeLessThan(
        stage.steps.findIndex(step => step.name === name)
      );
    }
  });

  // Projected producer attempts behind certificate runs 51777453405 and 51776689266.
  it.each([
    [
      51775891855,
      'fab47504fcb8089d61414bc3fecdcc540e3b43c3',
      160068670915,
      160067085451,
    ],
    [
      51775784382,
      '596c4b91c87d47b6abf39de8bdcb6bc594b8dedb',
      160066242855,
      160064395086,
    ],
  ])(
    'explains the skipped canonical child after a failed capture in %i',
    async (id, sha, childId, shardId) => {
      const { context, run, child } = failedCapture();
      Object.assign(run, { id, head_sha: sha });
      Object.assign(child, {
        id: childId,
        run_id: id,
        head_sha: sha,
        conclusion: 'skipped',
      });
      const shard = {
        ...child,
        id: shardId,
        name: 'Capture Story Evidence (1/37)',
        conclusion: 'failure',
      };
      await expect(
        verifiedStoryCacheKey(context, async () => ({
          total_count: 2,
          jobs: [shard, child],
        }))
      ).rejects.toThrow(
        `run ${id} attempt 1: canonical story child ${childId} was completed/skipped. Capture Story Evidence (1/37) failed (job ${shardId})`
      );
    }
  );

  it('accepts the projected real exact-attempt REST payload, including branch and attempt fields', async () => {
    // Raw response retained with SHA256 4f63ad363a7157c6c346bd73abdea3ec47869adc44747ecbc2414df10192379b.
    const listing = JSON.parse(
      readFileSync(
        join(
          import.meta.dirname,
          'fixtures/component-story-completion-jobs.json'
        ),
        'utf8'
      )
    );
    const child = listing.jobs.find(
      job => job.name === 'Component Story Evidence'
    );
    expect(child).toMatchObject({
      head_branch: 'main',
      run_attempt: 1,
      status: 'completed',
      conclusion: 'success',
    });
    expect(
      listing.jobs.find(job => job.name === 'Storybook A11y Checks (11/16)')
        .conclusion
    ).toBe('failure');
    const f = failedCapture();
    Object.assign(f.run, {
      id: child.run_id,
      run_attempt: child.run_attempt,
      head_sha: child.head_sha,
      head_branch: child.head_branch,
    });
    expect(await verifiedStoryCacheKey(f.context, async () => listing)).toBe(
      'component-story-evidence-43580738007-1'
    );
  });
  it('admits an exact successful canonical child despite an independent failed a11y shard', async () => {
    const f = failedCapture();
    const routes = [];
    expect(
      await verifiedStoryCacheKey(f.context, async route => {
        routes.push(route);
        return { total_count: f.jobs.length, jobs: f.jobs };
      })
    ).toBe('component-story-evidence-43580738007-1');
    expect(routes).toEqual([
      'repos/JovieInc/Jovie/actions/runs/43580738007/attempts/1/jobs?per_page=100',
    ]);
    expect(allowed(job.if, f.github, 'success')).toBe(true);
    expect(allowed(admission.if, f.github)).toBe(true);
    // Unverified events must not enter the per-target cancellation group.
    for (const result of ['skipped', 'failure', 'cancelled'])
      expect(allowed(job.if, f.github, result)).toBe(false);
    expect(allowed(job.if, f.github, 'success', true)).toBe(false);
    expect(job.needs).toBe('failed_capture');
    expect(admission.concurrency).toBeUndefined();
    expect(admission.permissions).toEqual({ contents: 'read' });
    expect(job.permissions).toEqual({ contents: 'read' });
  });
  it.each([
    [
      'foreign repository',
      f => {
        f.run.head_repository.full_name = 'fork/Jovie';
      },
    ],
    [
      'foreign repository identity',
      f => {
        f.run.head_repository.id = 99;
      },
    ],
    [
      'untrusted event',
      f => {
        f.run.event = 'pull_request';
      },
    ],
    [
      'other workflow',
      f => {
        f.run.name = 'Mutation Diff';
      },
    ],
    [
      'wrong workflow path',
      f => {
        f.run.path = '.github/workflows/ci.yml';
      },
    ],
    [
      'non-main branch',
      f => {
        f.run.head_branch = 'feature';
      },
    ],
    [
      'other ref',
      f => {
        f.context.ref = 'refs/heads/feature';
      },
    ],
    [
      'cancelled run',
      f => {
        f.run.conclusion = 'cancelled';
      },
    ],
    [
      'invalid attempt',
      f => {
        f.run.run_attempt = 0;
      },
    ],
  ])('rejects %s before any API read', async (_name, mutate) => {
    const f = failedCapture();
    mutate(f);
    let reads = 0;
    await expect(
      verifiedStoryCacheKey(f.context, async () => {
        reads++;
      })
    ).rejects.toThrow('untrusted');
    expect(reads).toBe(0);
  });
  it.each(['missing', 'failure', 'skipped', 'running', 'ambiguous'])(
    'rejects a %s canonical child',
    async kind => {
      const f = failedCapture();
      if (kind === 'missing') f.jobs.shift();
      else if (kind === 'ambiguous') f.jobs.push({ ...f.child, id: 999 });
      else if (kind === 'running') f.child.status = 'in_progress';
      else f.child.conclusion = kind;
      await expect(
        verifiedStoryCacheKey(f.context, async () => ({
          total_count: f.jobs.length,
          jobs: f.jobs,
        }))
      ).rejects.toThrow('canonical story child');
    }
  );
  it.each([
    'run_id',
    'run_attempt',
    'head_sha',
    'head_branch',
    'id',
    'duplicate',
    'truncated',
  ])('rejects mismatched or incomplete job identity: %s', async field => {
    const f = failedCapture();
    const listing = { total_count: f.jobs.length, jobs: f.jobs };
    if (field === 'truncated') listing.total_count++;
    else if (field === 'duplicate') f.jobs[1].id = f.child.id;
    else f.child[field] = field.startsWith('head_') ? 'wrong' : 0;
    await expect(
      verifiedStoryCacheKey(f.context, async () => listing)
    ).rejects.toThrow('job listing');
  });
  it('does not admit missing, malformed, or denied API proof', async () => {
    for (const response of [null, {}, { total_count: 0, jobs: [] }])
      await expect(
        verifiedStoryCacheKey(failedCapture().context, async () => response)
      ).rejects.toThrow('job listing');
    await expect(
      verifiedStoryCacheKey(failedCapture().context, async () => {
        throw new Error('HTTP 403');
      })
    ).rejects.toThrow('HTTP 403');
  });
  it.each(['success', 'denied', 'deferred', 'malformed'])(
    'the real CLI publishes a cache key only for valid proof (%s)',
    kind => {
      const f = failedCapture();
      const directory = mkdtempSync(join(tmpdir(), 'story-completion-cli-'));
      fixtureRoots.push(directory);
      const response = JSON.stringify({
        total_count: f.jobs.length,
        jobs: f.jobs,
      });
      const binary = join(directory, 'gh');
      writeFileSync(
        binary,
        `#!${process.execPath}\nprocess.stdout.write(${JSON.stringify(kind === 'malformed' ? '{' : response)});\nprocess.stderr.write(${JSON.stringify(kind === 'denied' ? 'HTTP 403' : '')});\nprocess.exitCode=${kind === 'denied' ? 1 : kind === 'deferred' ? 75 : 0};\n`
      );
      chmodSync(binary, 0o755);
      const eventPath = join(directory, 'event.json');
      const outputPath = join(directory, 'outputs');
      writeFileSync(eventPath, JSON.stringify(f.context.event));
      const result = spawnSync(
        process.execPath,
        [join(root, 'scripts/lib/component-story-completion.mjs')],
        {
          env: {
            ...process.env,
            PATH: `${directory}${delimiter}${process.env.PATH}`,
            GH_TOKEN: 'fixture-only-token',
            JOVIE_API_STATE_DIR: join(directory, 'api-state'),
            GITHUB_REF: f.context.ref,
            GITHUB_REPOSITORY: f.context.repository,
            GITHUB_EVENT_NAME: f.context.eventName,
            GITHUB_EVENT_PATH: eventPath,
            GITHUB_OUTPUT: outputPath,
          },
          encoding: 'utf8',
          timeout: 10000,
        }
      );
      expect(result.status, result.stderr).toBe(
        kind === 'success' ? 0 : kind === 'deferred' ? 75 : 1
      );
      expect(existsSync(outputPath)).toBe(kind === 'success');
      if (kind === 'success')
        expect(result.stdout).toContain('Component Story Evidence succeeded');
      else expect(result.stderr).toContain('::error::');
      if (kind === 'success')
        expect(readFileSync(outputPath, 'utf8')).toBe(
          'cache-key=component-story-evidence-43580738007-1\n'
        );
    }
  );
  it('requires exact cache admission and restore before certification work can continue', () => {
    const lookup = admission.steps.find(step => step.id === 'cache');
    const restored = steps.find(step => step.id === 'admitted_capture');
    expect(lookup.with).toMatchObject({
      'fail-on-cache-miss': true,
    });
    expect(restored.with['fail-on-cache-miss']).toBe(true);
    for (const restore of [lookup, restored]) {
      expect(restore.with['restore-keys']).toBeUndefined();
      expect(restore['continue-on-error']).toBeUndefined();
    }
    expect(lookup.with.key).toBe('${{ steps.canonical.outputs.cache-key }}');
    expect(restored.with.key).toBe(
      '${{ needs.failed_capture.outputs.cache-key }}'
    );
    expect(admission.steps.at(-1).name).toBe(
      'Require current capture bindings'
    );
    expect(admission.steps.at(-1).run).toContain('--require-current-cache');
    const gates = [
      admission.steps.find(
        step => step.name === 'Require exact capture cache admission'
      ),
      steps.find(step => step.name === 'Require exact restored capture'),
    ];
    for (const gate of gates)
      for (const [hit, matched, expected] of [
        ['true', 'component-story-evidence-43580738007-1', 0],
        ['', '', 1],
        ['false', 'component-story-evidence-43580738007-1-newer', 1],
        ['true', 'component-story-evidence-43580738007-2', 1],
      ]) {
        const root = mkdtempSync(join(tmpdir(), 'exact-story-cache-'));
        fixtureRoots.push(root);
        const result = spawnSync(
          'bash',
          ['-c', `${gate.run}\nprintf admitted > "$MARKER"`],
          {
            env: {
              ...process.env,
              EXPECTED_KEY: 'component-story-evidence-43580738007-1',
              MATCHED_KEY: String(matched),
              CACHE_HIT: String(hit),
              MARKER: join(root, 'marker'),
            },
            encoding: 'utf8',
          }
        );
        expect(result.status, result.stderr).toBe(expected);
        if (expected) expect(result.stdout).toContain('::error::');
        expect(existsSync(join(root, 'marker'))).toBe(expected === 0);
      }
  });
});
