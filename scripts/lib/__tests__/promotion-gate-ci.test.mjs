import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  awaitBuildInfo,
  awaitEvidenceRunIds,
  bindLiveProductionSha,
  buildGitFetchInvocation,
  changedPaths,
  EVIDENCE_LIST_PAGE,
  evidenceArtifactName,
  evidenceListPath,
  goldenPathRunsPath,
  projectInspectDeployment,
  RATE_LIMIT_WAIT_MS,
  readBuildInfoOnce,
  TRANSIENT_WAIT_MS,
  unexpiredEvidenceRunIds,
} from '../../promotion-gate-ci.mjs';

const root = resolve(import.meta.dirname, '../../..');
const BASE = 'a'.repeat(40);
const CANDIDATE = 'b'.repeat(40);
const DEPLOYMENT = 'dpl_7Gu4wr3uUeGn8jkVhWFBq4Z6n5Xa';

const inspectDoc = (over = {}) => ({
  id: DEPLOYMENT,
  url: 'jovie-abc.vercel.app',
  readyState: 'READY',
  target: 'production',
  builds: [{ id: 'bld_1', output: 'x'.repeat(80) }],
  meta: { githubCommitSha: 'c'.repeat(40) },
  ...over,
});

const buildInfo = (over = {}) => ({
  commitSha: BASE,
  deploymentId: DEPLOYMENT,
  environment: 'production',
  ...over,
});

describe('inspect projection ignores the missing commit field', () => {
  it('keeps id, url, readyState, and target from printJson', () => {
    const projected = projectInspectDeployment(
      `status line\n${JSON.stringify(inspectDoc(), null, 2)}\n`
    );
    expect(projected).toEqual({
      id: DEPLOYMENT,
      url: 'jovie-abc.vercel.app',
      readyState: 'READY',
      target: 'production',
    });
  });

  it('accepts a > prefixed inspect body', () => {
    const projected = projectInspectDeployment(
      `> ${JSON.stringify(inspectDoc())}\n`
    );
    expect(projected?.id).toBe(DEPLOYMENT);
    expect(projected).not.toHaveProperty('builds');
    expect(projected).not.toHaveProperty('meta');
  });

  it('rejects a body that only has meta.githubCommitSha', () => {
    expect(
      projectInspectDeployment(
        JSON.stringify({ meta: { githubCommitSha: BASE } })
      )
    ).toBeNull();
  });
});

describe('live production SHA binds build-info to the inspect id', () => {
  it('returns the build-info SHA when the deployment matches', () => {
    expect(
      bindLiveProductionSha({
        inspect: projectInspectDeployment(JSON.stringify(inspectDoc())),
        buildInfo: buildInfo(),
      })
    ).toEqual({ sha: BASE, reason: '' });
  });

  it('fail-closes when build-info is empty, short, or a different deployment', () => {
    const inspect = projectInspectDeployment(JSON.stringify(inspectDoc()));
    expect(bindLiveProductionSha({ inspect, buildInfo: {} }).sha).toBe('');
    expect(
      bindLiveProductionSha({
        inspect,
        buildInfo: buildInfo({ commitSha: 'abc' }),
      }).reason
    ).toContain('not 40 hex');
    expect(
      bindLiveProductionSha({
        inspect,
        buildInfo: buildInfo({ deploymentId: 'dpl_other' }),
      }).reason
    ).toContain('does not match');
    expect(
      bindLiveProductionSha({
        inspect: projectInspectDeployment(
          JSON.stringify(inspectDoc({ readyState: 'ERROR' }))
        ),
        buildInfo: buildInfo(),
      }).sha
    ).toBe('');
    expect(
      bindLiveProductionSha({
        inspect: projectInspectDeployment(
          JSON.stringify(inspectDoc({ target: 'preview' }))
        ),
        buildInfo: buildInfo(),
      }).sha
    ).toBe('');
  });

  it('prints the SHA and a visible error without failing the process', () => {
    const dir = mkdtempSync(join(tmpdir(), 'resolve-base-'));
    const inspect = join(dir, 'inspect.json');
    const info = join(dir, 'build-info.json');
    writeFileSync(inspect, JSON.stringify(inspectDoc()));
    writeFileSync(info, JSON.stringify(buildInfo()));
    const ok = spawnSync(
      'node',
      [
        'scripts/promotion-gate-ci.mjs',
        'resolve-base',
        '--inspect',
        inspect,
        '--build-info',
        info,
      ],
      { cwd: root, encoding: 'utf8' }
    );
    expect(ok.status).toBe(0);
    expect(ok.stdout.trim()).toBe(BASE);
    expect(ok.stderr).toContain(DEPLOYMENT);
    expect(ok.stderr).not.toContain('c'.repeat(40));

    writeFileSync(info, '');
    const blocked = spawnSync(
      'node',
      [
        'scripts/promotion-gate-ci.mjs',
        'resolve-base',
        '--inspect',
        inspect,
        '--build-info',
        info,
      ],
      { cwd: root, encoding: 'utf8' }
    );
    expect(blocked.status).toBe(0);
    expect(blocked.stdout.trim()).toBe('');
    expect(blocked.stderr).toContain('::error::');
  });
});

describe('live build-info read is bounded and says why it blocked (JOV-17681)', () => {
  const http = (status, mitigated = '') => ({
    status: 22,
    stdout: '',
    stderr: `${status} ${mitigated}`,
  });
  const ok = body => ({ status: 0, stdout: body, stderr: '200 ' });
  /** Real reader over scripted curl answers; the last answer repeats. */
  const run = async (...answers) => {
    let t = 0;
    let reads = 0;
    const result = await awaitBuildInfo({
      read: () =>
        readBuildInfoOnce('https://example.invalid/build-info', () => {
          const answer = answers[Math.min(reads, answers.length - 1)];
          reads += 1;
          return typeof answer === 'function' ? answer(t) : answer;
        }),
      now: () => t,
      sleep: async ms => {
        t += ms;
      },
      log: () => {},
    });
    return { ...result, reads, waitedMs: t };
  };

  it('rides out a full 600 s firewall window that opened just before the read', async () => {
    const r = await run(t =>
      t < 600_000 ? http(429, 'deny') : ok(JSON.stringify(buildInfo()))
    );
    expect(r.reason).toBe('');
    expect(JSON.parse(r.body).commitSha).toBe(BASE);
    expect(r.waitedMs).toBeGreaterThanOrEqual(600_000);
    expect(r.waitedMs).toBeLessThanOrEqual(RATE_LIMIT_WAIT_MS);
    // Under the firewall's own 60-per-window cap on this path.
    expect(r.reads).toBeLessThan(60);
  });

  it('recovers from a transport drop and a 5xx', async () => {
    const r = await run(
      { status: 28, stdout: '', stderr: '200 ' },
      http(503),
      ok(JSON.stringify(buildInfo()))
    );
    expect(r.reason).toBe('');
    expect(r.reads).toBe(3);
  });

  it.each([
    ['a persistent rate limit', http(429, 'deny'), RATE_LIMIT_WAIT_MS, '429'],
    ['a persistent 5xx', http(503), TRANSIENT_WAIT_MS, 'HTTP 503'],
    [
      'no connection',
      { status: 7, stdout: '', stderr: '000 ' },
      TRANSIENT_WAIT_MS,
      'curl exit 7',
    ],
    ['a deny', http(403, 'deny'), 0, 'x-vercel-mitigated: deny'],
    ['a bot challenge', http(429, 'challenge'), 0, 'challenge'],
    ['a missing route', http(404), 0, 'HTTP 404'],
  ])('blocks on %s at its bound', async (_label, answer, bound, reason) => {
    const r = await run(answer);
    expect(r.body).toBe('');
    expect(r.waitedMs).toBe(bound);
    expect(r.reason).toContain('production build-info is unavailable');
    expect(r.reason).toContain(reason);
  });
});

describe('release-range git fetch stays authenticated and out of argv', () => {
  it('puts the token in the config-env header only', () => {
    const token = 'ghs_secret_token_value';
    const plan = buildGitFetchInvocation(BASE, CANDIDATE, {
      GITHUB_REPOSITORY: 'JovieInc/Jovie',
      GH_TOKEN: token,
      PATH: '/usr/bin',
    });
    const rendered = plan.args.join(' ');
    expect(rendered).not.toContain(token);
    expect(rendered).not.toContain(plan.env.JOVIE_GIT_AUTH_HEADER);
    expect(plan.args).toContain(
      '--config-env=http.https://github.com/JovieInc/Jovie.git.extraheader=JOVIE_GIT_AUTH_HEADER'
    );
    expect(plan.args).toContain('https://github.com/JovieInc/Jovie.git');
    expect(plan.args.slice(-2)).toEqual([BASE, CANDIDATE]);
    expect(
      plan.env.JOVIE_GIT_AUTH_HEADER.startsWith('AUTHORIZATION: basic ')
    ).toBe(true);
  });

  it('returns no paths when the checkout has no token', () => {
    expect(changedPaths(BASE, CANDIDATE, {})).toBeNull();
  });
});

describe('exact-candidate evidence lookup', () => {
  it('asks for one page of the SHA-named artifact', () => {
    expect(evidenceArtifactName(CANDIDATE)).toBe(
      `journey-evidence-${CANDIDATE}`
    );
    expect(evidenceListPath('JovieInc/Jovie', CANDIDATE)).toBe(
      `repos/JovieInc/Jovie/actions/artifacts?name=journey-evidence-${CANDIDATE}&per_page=${EVIDENCE_LIST_PAGE}`
    );
    expect(EVIDENCE_LIST_PAGE).toBe(100);
    expect(evidenceListPath('not a repo', CANDIDATE)).toBeNull();
  });

  it('keeps unexpired artifacts whose run head is the candidate', () => {
    const ids = unexpiredEvidenceRunIds(
      {
        artifacts: [
          {
            expired: true,
            created_at: '2026-10-22T18:00:00Z',
            workflow_run: { id: 3, head_sha: CANDIDATE },
          },
          {
            expired: false,
            created_at: '2026-10-22T17:00:00Z',
            workflow_run: { id: 2, head_sha: CANDIDATE },
          },
          {
            expired: false,
            created_at: '2026-10-22T19:00:00Z',
            workflow_run: { id: 9, head_sha: BASE },
          },
          {
            expired: false,
            created_at: '2026-10-22T18:30:00Z',
            workflow_run: { id: 4, head_sha: CANDIDATE },
          },
        ],
      },
      CANDIDATE
    );
    expect(ids).toEqual(['4', '2']);
  });
});

describe('bounded wait for Golden Path evidence (JOV-16161)', () => {
  const evidence = id => ({
    artifacts: [
      {
        name: evidenceArtifactName(CANDIDATE),
        expired: false,
        created_at: '2026-11-29T08:00:00Z',
        workflow_run: { id, head_sha: CANDIDATE },
      },
    ],
  });
  const main = {
    id: 77,
    head_sha: CANDIDATE,
    head_branch: 'main',
    event: 'push',
    run_started_at: '2026-11-29T07:50:00Z',
    status: 'completed',
    conclusion: 'success',
  };
  const running = {
    workflow_runs: [{ ...main, status: 'in_progress', conclusion: null }],
  };
  const clock = () => {
    let t = 0;
    return {
      now: () => t,
      sleep: async ms => {
        t += ms;
      },
    };
  };

  it('reads only Golden Path runs for the exact candidate', () => {
    expect(goldenPathRunsPath('JovieInc/Jovie', CANDIDATE)).toBe(
      `repos/JovieInc/Jovie/actions/workflows/golden-path.yml/runs?branch=main&head_sha=${CANDIDATE}&per_page=100`
    );
    expect(goldenPathRunsPath('JovieInc/Jovie', 'nope')).toBeNull();
  });

  it.each([
    [],
    [{ ...main, head_sha: BASE }],
    [{ ...main, head_branch: 'repair' }],
    [{ ...main, conclusion: 'timed_out' }],
    [{ ...main, conclusion: 'cancelled' }],
    [{ ...main, run_started_at: '2026-11-29T09:00:00Z' }],
    [main, { ...main, id: 78, conclusion: 'failure' }],
  ])(
    'never reuses evidence for missing or unsuccessful main attempts %j',
    async (...runs) => {
      const result = await awaitEvidenceRunIds({
        candidate: CANDIDATE,
        waitMs: 0,
        listArtifacts: async () => evidence(77),
        listRuns: async () => ({ workflow_runs: runs }),
      });
      expect(result.runIds).toEqual([]);
    }
  );

  it('fetches both receipts for grading when live price probes fail after the journeys (51893659752)', async () => {
    const result = await awaitEvidenceRunIds({
      candidate: CANDIDATE,
      waitMs: 0,
      listRuns: async () => ({
        workflow_runs: [{ ...main, conclusion: 'failure' }],
      }),
      listArtifacts: async () => evidence(main.id),
    });
    expect(result.runIds).toEqual(['77']);
  });

  it('waits while the run is in flight, then returns its evidence', async () => {
    const c = clock();
    const lists = [running, running, { workflow_runs: [main] }];
    const logs = [];
    const result = await awaitEvidenceRunIds({
      candidate: CANDIDATE,
      waitMs: 900_000,
      listArtifacts: async () => evidence(77),
      listRuns: async () => lists.shift(),
      ...c,
      log: m => logs.push(m),
    });
    expect(result.runIds).toEqual(['77']);
    expect(c.now()).toBe(60_000);
    expect(logs).toHaveLength(2);
    expect(logs[0]).toContain('run 77 is in_progress');
  });

  it('stops at once when no Golden Path run is in flight', async () => {
    const c = clock();
    let runReads = 0;
    const result = await awaitEvidenceRunIds({
      candidate: CANDIDATE,
      waitMs: 900_000,
      listArtifacts: async () => ({ artifacts: [] }),
      listRuns: async () => {
        runReads += 1;
        return null;
      },
      ...c,
      log: () => {},
    });
    expect(result).toEqual({ runIds: [], reason: 'no-run-in-flight' });
    expect(runReads).toBe(1);
    expect(c.now()).toBe(0);
  });

  it('gives up when the wait budget is spent, so the gate still blocks', async () => {
    const c = clock();
    const result = await awaitEvidenceRunIds({
      candidate: CANDIDATE,
      waitMs: 90_000,
      listArtifacts: async () => ({ artifacts: [] }),
      listRuns: async () => running,
      ...c,
      log: () => {},
    });
    expect(result).toEqual({ runIds: [], reason: 'wait-budget-spent' });
    expect(c.now()).toBe(90_000);
  });

  it('never waits without a budget', async () => {
    let runReads = 0;
    const result = await awaitEvidenceRunIds({
      candidate: CANDIDATE,
      waitMs: 0,
      listArtifacts: async () => ({ artifacts: [] }),
      listRuns: async () => {
        runReads += 1;
        return running;
      },
      ...clock(),
      log: () => {},
    });
    expect(result.reason).toBe('wait-budget-spent');
    expect(runReads).toBe(1);
  });

  it('defers a spent wait-0 budget only while Golden Path is in flight', async () => {
    let runReads = 0;
    const deferred = await awaitEvidenceRunIds({
      candidate: CANDIDATE,
      waitMs: 0,
      deferInFlight: true,
      listArtifacts: async () => ({ artifacts: [] }),
      listRuns: async () => {
        runReads += 1;
        return running;
      },
      ...clock(),
      log: () => {},
    });
    expect(deferred).toEqual({ runIds: [], reason: 'deferred-in-flight' });
    expect(runReads).toBe(1);

    runReads = 0;
    const idle = await awaitEvidenceRunIds({
      candidate: CANDIDATE,
      waitMs: 0,
      deferInFlight: true,
      listArtifacts: async () => ({ artifacts: [] }),
      listRuns: async () => {
        runReads += 1;
        return { workflow_runs: [] };
      },
      ...clock(),
      log: () => {},
    });
    expect(idle).toEqual({ runIds: [], reason: 'no-run-in-flight' });
    expect(runReads).toBe(1);
  });

  it('is wired into the production journey gate with the range and a 15 minute cap', () => {
    const release = readFileSync(
      join(root, '.github/workflows/production-release.yml'),
      'utf8'
    );
    expect(release).toContain(
      '--out-dir "$gate_dir/evidence" --range "$gate_dir/range.json" --wait-seconds 900'
    );
    expect(release).toContain(
      '--out-dir "$gate_dir/evidence" --range "$gate_dir/range.json" --wait-seconds 0 --defer-in-flight true'
    );
  });
});
