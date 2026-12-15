// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectInteractionHotPaths } from './performance-interaction-manifest';
import { buildInteractionLatencyReport } from './performance-interaction-report';
import {
  compareSurfaceMeasurements,
  loadTrustedSurfaceBaseline,
  promoteSurfaceBaseline,
  type SurfaceAttempt,
  type SurfaceBaselineBundle,
  type SurfaceBaselineTrust,
  type SurfaceProfile,
  surfaceEvidenceDigest,
  type TrustedSurfaceBaseline,
} from './performance-surface-comparator';
import { runSurfaceComparison } from './performance-surface-compare';

const epoch = Date.parse('2026-10-21T00:00:00Z');
const at = (minute: number) => new Date(epoch + minute * 60_000).toISOString();
const now = epoch + 50 * 60_000;
const candidateHead = 'c'.repeat(40);
const directories: string[] = [];
function stubGitConfig(globalConfig: string) {
  for (const key of Object.keys(process.env))
    if (key.startsWith('GIT_')) vi.stubEnv(key, undefined);
  vi.stubEnv('GIT_CONFIG_GLOBAL', globalConfig);
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const path of directories.splice(0))
    rmSync(path, { recursive: true, force: true });
});

const profile = (platform: SurfaceProfile['platform']): SurfaceProfile => ({
  scenarioId: 'chat-message-round-trip',
  platform,
  browser: platform === 'native' ? 'webkit-26' : 'chromium-142',
  measurementVersion: 'chat-probe/v1',
  fixtureVersion: 'mock-stream/v1',
  workload: {
    authPersona: 'creator-ready',
    buildMode: 'production',
    cacheState: 'warm',
    cpuProfile: 'unthrottled',
    datasetSize: '5-messages',
    networkProfile: 'mock-stream',
    viewport: platform === 'phone' ? '390x844' : '1440x900',
    workers: 8,
  },
});
const profiles = ['desktop', 'phone', 'native'].map(platform =>
  profile(platform as SurfaceProfile['platform'])
);
const values = (feedback = 40, usable = 140) => ({
  p50FirstFeedbackMs: feedback,
  p95FirstFeedbackMs: feedback,
  p95UsableStateMs: usable,
  p95RenderToInteractiveMs: 20,
  maxDroppedFrameCount: 0,
});

function run(
  p: SurfaceProfile,
  id: string,
  head: string,
  minute: number,
  feedback = 40,
  usable = 140
): SurfaceAttempt {
  return {
    id,
    head,
    profile: p,
    startedAt: at(minute),
    completedAt: at(minute + 0.1),
    attempt: 1,
    status: 'pass',
    samples: Array.from({ length: 5 }, (_, runIndex) => ({
      scenarioId: p.scenarioId,
      runIndex,
      firstFeedbackMs: feedback,
      usableStateMs: usable,
      renderToInteractiveMs: 20,
      droppedFrameCount: 0,
    })),
  };
}
const candidate = (
  head = candidateHead,
  feedback = 40,
  usable = 140,
  prefix = 'candidate',
  minute = 30
) =>
  profiles.map(p =>
    run(p, `${prefix}-${p.platform}`, head, minute, feedback, usable)
  );
const compare = (
  baseline: TrustedSurfaceBaseline,
  runs = candidate(),
  head = candidateHead,
  checkedAt = now
) => compareSurfaceMeasurements(baseline, runs, head, checkedAt);
const controlCohort = (head: string, minutes: number[], lastFeedback = 40) =>
  profiles.flatMap(p =>
    minutes.map((minute, index) =>
      run(
        p,
        `control-${head}-${p.platform}-${minute}`,
        head,
        minute,
        index === minutes.length - 1 ? lastFeedback : 40
      )
    )
  );

function withFeedbackNoise(
  bundle: SurfaceBaselineBundle,
  allowance = 2
): SurfaceBaselineBundle {
  return {
    ...bundle,
    policy: {
      ...bundle.policy,
      surfaces: bundle.policy.surfaces.map(surface => ({
        ...surface,
        noiseAllowance: {
          ...surface.noiseAllowance,
          p50FirstFeedbackMs: allowance,
          p95FirstFeedbackMs: allowance,
        },
      })),
    },
    controls: bundle.controls.map((control, index) => ({
      ...control,
      samples: control.samples.map(sample => ({
        ...sample,
        firstFeedbackMs: index % 3 === 2 ? 42 : 40,
      })),
    })),
  };
}

function fixture(
  change?: (bundle: SurfaceBaselineBundle) => SurfaceBaselineBundle
) {
  const root = mkdtempSync(join(tmpdir(), 'jovie-surface-'));
  directories.push(root);
  const emptyConfig = join(root, 'empty.gitconfig');
  writeFileSync(emptyConfig, '');
  stubGitConfig(emptyConfig);
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git('init', '--quiet');
  git('config', 'user.name', 'Comparator fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', 'https://github.com/JovieInc/Jovie.git');
  writeFileSync(join(root, 'seed'), 'fixture');
  git('add', 'seed');
  git('commit', '--quiet', '-m', 'fixture root');
  const head = git('rev-parse', 'HEAD');
  let bundle: SurfaceBaselineBundle = {
    schema: 'jovie-surface-baseline/v1',
    policy: {
      declaredAt: at(0),
      maxAgeMs: 60 * 60_000,
      sampleCount: 5,
      surfaces: profiles.map(p => ({
        profile: p,
        ceilings: { ...values(100, 300), p95RenderToInteractiveMs: 50 },
        noiseAllowance: { ...values(0, 0), p95RenderToInteractiveMs: 0 },
      })),
    },
    controls: controlCohort(head, [1, 2, 3]),
    history: [
      {
        parentDigest: null,
        runs: candidate(head, 40, 140, 'baseline', 10),
      },
    ],
  };
  if (change) bundle = change(bundle);
  function store(next: SurfaceBaselineBundle) {
    const raw = JSON.stringify(next, null, 2) + '\n';
    writeFileSync(join(root, 'baseline.json'), raw);
    git('add', 'baseline.json');
    git('commit', '--quiet', '-m', 'fixture evidence');
    const commit = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/remotes/origin/main', commit);
    const trust: SurfaceBaselineTrust = {
      repository: 'JovieInc/Jovie',
      ref: 'refs/remotes/origin/main',
      commit,
      path: 'baseline.json',
      digest: createHash('sha256').update(raw).digest('hex'),
    };
    return trust;
  }
  const trust = store(bundle);
  return {
    root,
    git,
    head,
    bundle,
    store,
    trust,
    load: () => loadTrustedSurfaceBaseline(root, trust, now),
  };
}

describe('trusted surface regression comparator', () => {
  it('compares regressions, improvements, and missing surfaces', () => {
    const f = fixture();
    const runs = candidate(candidateHead, 45, 150);
    expect(
      buildInteractionLatencyReport({
        samples: runs[0]!.samples,
        scenarios: selectInteractionHotPaths({
          scenarioIds: ['chat-message-round-trip'],
        }),
      }).status
    ).toBe('pass');
    expect(compare(f.load(), runs)).toMatchObject({
      status: 'fail',
      reasons: [expect.stringContaining('regression:')],
    });
    expect(compare(f.load(), candidate(candidateHead, 35, 120)).status).toBe(
      'pass'
    );
    expect(compare(f.load(), candidate().slice(0, 1))).toMatchObject({
      status: 'fail',
      reasons: [expect.stringContaining('missing required surfaces')],
    });
    expect(compare(f.load(), []).status).toBe('fail');
  });

  it.each([
    ['platform', false],
    ['browser', false],
    ['measurementVersion', false],
    ['fixtureVersion', false],
    ['authPersona', true],
    ['buildMode', true],
    ['cacheState', true],
    ['cpuProfile', true],
    ['datasetSize', true],
    ['networkProfile', true],
    ['viewport', true],
    ['workers', true],
  ] as const)('rejects incompatible %s (workload %s)', (field, workload) => {
    const f = fixture();
    const runs = candidate();
    const original = runs[0]!;
    const changed = { [field]: field === 'workers' ? 1 : 'changed' };
    runs[0] = {
      ...original,
      profile: workload
        ? {
            ...original.profile,
            workload: { ...original.profile.workload, ...changed },
          }
        : { ...original.profile, ...changed },
    };
    expect(compare(f.load(), runs).status).toBe('fail');
  });

  it('keeps a failed first attempt failed when its retry passes', () => {
    const f = fixture();
    const runs = candidate();
    const first = { ...runs[0]!, status: 'fail' as const };
    const retry = { ...runs[0]!, id: 'retry', attempt: 2 };
    expect(compare(f.load(), [first, ...runs.slice(1), retry])).toMatchObject({
      status: 'fail',
      diagnosticRetries: 1,
      reasons: ['failed or missing first attempt'],
    });
    expect(compare(f.load(), [...runs.slice(1), retry]).status).toBe('fail');
  });

  it('never scores diagnostic retries even if their metrics fail', () => {
    const f = fixture();
    const runs = candidate();
    const retry = {
      ...runs[0]!,
      id: 'retry',
      attempt: 2,
      status: 'fail' as const,
      samples: [],
    };
    expect(compare(f.load(), [...runs, retry])).toMatchObject({
      status: 'pass',
      diagnosticRetries: 1,
    });
  });

  it('rejects malformed, stale, future, and wrong-head evidence', () => {
    const f = fixture();
    const baseline = f.load();
    const samples = candidate()[0]!.samples;
    for (const invalid of [
      samples.slice(1),
      [...samples, samples[0]!],
      samples.map(sample => ({ ...sample, usableStateMs: NaN })),
      samples.map(sample => ({ ...sample, renderToInteractiveMs: undefined })),
      samples.map(sample => ({ ...sample, runIndex: 0 })),
      samples.map(sample => ({ ...sample, runIndex: sample.runIndex + 1 })),
      samples.map(sample => ({ ...sample, scenarioId: 'other' })),
      samples.map(sample => ({ ...sample, droppedFrameCount: 0.5 })),
    ]) {
      expect(
        compare(baseline, [
          { ...candidate()[0]!, samples: invalid },
          ...candidate().slice(1),
        ]).status
      ).toBe('fail');
    }
    expect(
      compare(baseline, candidate(), candidateHead, epoch + 120 * 60_000).status
    ).toBe('fail');
    const runs = candidate();
    for (const override of [
      { completedAt: at(90) },
      { startedAt: at(40), completedAt: at(30) },
      { startedAt: at(0) },
      { head: 'd'.repeat(40) },
      { attempt: 0 },
    ]) {
      expect(
        compare(baseline, [{ ...runs[0]!, ...override }, ...runs.slice(1)])
          .status
      ).toBe('fail');
    }
    expect(compare(baseline, runs, '').status).toBe('fail');
  });

  it.each([20, 40])(
    'checks each baseline profile at load and comparison (max age %i minutes)',
    maxAgeMinutes => {
      const f = fixture(bundle => ({
        ...bundle,
        policy: { ...bundle.policy, maxAgeMs: maxAgeMinutes * 60_000 },
        controls: [
          ...bundle.controls,
          ...controlCohort(bundle.controls[0]!.head, [40, 41, 42]),
        ],
        history: bundle.history.map(entry => ({
          ...entry,
          runs: entry.runs.map(baseline =>
            baseline.profile.platform === 'phone'
              ? baseline
              : { ...baseline, startedAt: at(45), completedAt: at(45.1) }
          ),
        })),
      }));
      if (maxAgeMinutes === 20) {
        expect(f.load).toThrow('stale baseline evidence');
      } else {
        const baseline = f.load();
        expect(
          compare(
            baseline,
            candidate(candidateHead, 40, 140, 'fresh', 48),
            candidateHead,
            epoch + 51 * 60_000
          )
        ).toMatchObject({
          status: 'fail',
          reasons: ['stale baseline evidence'],
        });
      }
    }
  );

  it('ignores checkout policy edits and candidate-supplied ceilings or history', () => {
    const f = fixture();
    expect(compare({ provenance: f.trust }).status).toBe('fail');
    writeFileSync(
      join(f.root, 'baseline.json'),
      '{"policy":"replaced by candidate"}'
    );
    expect(compare(f.load()).status).toBe('pass');
    const trustFile = join(f.root, 'host-trust.json');
    const candidateFile = join(f.root, 'candidate.json');
    writeFileSync(trustFile, JSON.stringify(f.trust));
    writeFileSync(
      candidateFile,
      JSON.stringify({
        runs: candidate(candidateHead, 60),
        policy: { surfaces: [], ceilings: 99999 },
        history: [],
      })
    );
    expect(
      runSurfaceComparison(f.root, trustFile, candidateFile, candidateHead, now)
        .status
    ).toBe('fail');
  });

  it('rejects tampered evidence and rewritten repository origins', () => {
    const ambientRoot = mkdtempSync(
      join(tmpdir(), 'jovie-surface-git-config-')
    );
    directories.push(ambientRoot);
    const ambientConfig = join(ambientRoot, 'ambient.gitconfig');
    writeFileSync(
      ambientConfig,
      '[url "https://rewritten.invalid/"]\n\tinsteadOf = https://github.com/\n'
    );
    stubGitConfig(ambientConfig);
    const f = fixture();
    expect(f.load().provenance.repository).toBe('JovieInc/Jovie');
    const ref = 'refs/remotes/origin/release/2026-10';
    f.git('update-ref', ref, f.trust.commit);
    expect(
      loadTrustedSurfaceBaseline(f.root, { ...f.trust, ref }, now).provenance
        .commit
    ).toBe(f.trust.commit);
    vi.stubEnv('GIT_CONFIG_GLOBAL', ambientConfig);
    expect(f.load).toThrow('repository provenance mismatch');
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(f.root, 'empty.gitconfig'));
    expect(f.load().provenance.repository).toBe('JovieInc/Jovie');
    for (const override of [
      { digest: '0'.repeat(64) },
      { commit: f.head },
      { ref: 'HEAD' },
      { ref: 'refs/remotes/origin/candidate' },
      { repository: 'other/repo' },
      { path: '../baseline.json' },
    ]) {
      expect(() =>
        loadTrustedSurfaceBaseline(
          f.root,
          { ...f.trust, ...override } as SurfaceBaselineTrust,
          now
        )
      ).toThrow();
    }
    f.git('remote', 'set-url', 'origin', 'https://example.invalid/Jovie.git');
    expect(f.load).toThrow('repository provenance mismatch');
    const untrustedHead = fixture(bundle => ({
      ...bundle,
      history: [{ parentDigest: null, runs: candidate() }],
    }));
    expect(untrustedHead.load).toThrow();
  });

  it('qualifies declared noise with repeated identical-head controls', () => {
    const f = fixture(bundle => withFeedbackNoise(bundle, 50));
    const baseline = f.load();
    expect(compare(baseline, candidate(candidateHead, 42)).status).toBe('pass');
    // Declared 50ms cannot hide 3ms: controls demonstrated only 2ms.
    expect(compare(baseline, candidate(candidateHead, 43)).status).toBe('fail');
    expect(compare(baseline, candidate(candidateHead, 100)).status).toBe(
      'fail'
    );
  });

  it('preserves old controls while qualifying a newer identical-head cohort', () => {
    const f = fixture();
    const refreshed = {
      ...f.bundle,
      controls: [
        ...f.bundle.controls,
        ...controlCohort(f.trust.commit, [20, 21, 22]),
      ],
    };
    const trust = f.store(refreshed);
    const baseline = loadTrustedSurfaceBaseline(f.root, trust, now);
    expect(compare(baseline).status).toBe('pass');
    const proposal = promoteSurfaceBaseline(
      baseline,
      candidate(trust.commit),
      now
    );
    expect(proposal.controls).toEqual(refreshed.controls);
    expect(proposal.history[0]).toEqual(f.bundle.history[0]);
  });

  it.each([
    { tied: false, reverse: false },
    { tied: false, reverse: true },
    { tied: true, reverse: false },
    { tied: true, reverse: true },
  ])(
    'selects the newest cohort with SHA ties, without pooling noise ($tied/$reverse)',
    ({ tied, reverse }) => {
      const f = fixture(withFeedbackNoise);
      const controls = [
        ...f.bundle.controls,
        ...controlCohort(f.trust.commit, tied ? [1, 2, 3] : [20, 21, 22]),
      ];
      const trust = f.store({
        ...f.bundle,
        controls: reverse ? controls.reverse() : controls,
      });
      const baseline = loadTrustedSurfaceBaseline(f.root, trust, now);
      const result = compare(baseline, candidate(candidateHead, 41));
      const expected = tied && f.head < f.trust.commit ? 'pass' : 'fail';
      expect(result.status).toBe(expected);
      if (expected === 'fail')
        expect(result.reasons).toEqual([
          expect.stringContaining('regression:'),
        ]);
    }
  );

  it.each([2, 3, 4])(
    'does not bypass noise qualification with %i newer controls',
    count => {
      const f = fixture();
      const trust = f.store({
        ...f.bundle,
        controls: [
          ...f.bundle.controls,
          ...controlCohort(
            f.trust.commit,
            Array.from({ length: count }, (_, index) => 20 + index),
            41
          ),
        ],
      });
      const load = () => loadTrustedSurfaceBaseline(f.root, trust, now);
      if (count < 3) {
        expect(compare(load()).status).toBe('pass');
      } else {
        expect(load).toThrow('unqualified control noise:');
      }
    }
  );

  it('never relaxes absolute ceilings with noise', () => {
    const f = fixture(bundle => ({
      ...bundle,
      policy: {
        ...bundle.policy,
        surfaces: bundle.policy.surfaces.map(surface => ({
          ...surface,
          noiseAllowance: { ...surface.noiseAllowance, p95UsableStateMs: 30 },
        })),
      },
      controls: bundle.controls.map((control, index) => ({
        ...control,
        samples: control.samples.map(sample => ({
          ...sample,
          usableStateMs: index % 3 === 2 ? 290 : 270,
        })),
      })),
      history: bundle.history.map(entry => ({
        ...entry,
        runs: entry.runs.map(control => ({
          ...control,
          samples: control.samples.map(sample => ({
            ...sample,
            usableStateMs: 290,
          })),
        })),
      })),
    }));
    expect(compare(f.load(), candidate(candidateHead, 40, 300))).toMatchObject({
      status: 'fail',
      reasons: ['absolute ceiling exceeded: p95UsableStateMs'],
    });
  });

  it('rejects undeclared, unqualified, insufficient, or nonidentical controls', () => {
    const f = fixture();
    const { controls, policy } = f.bundle;
    const first = controls[0]!;
    const rest = controls.slice(1);
    const cases = [
      { controls: rest },
      { controls: [{ ...first, head: candidateHead }, ...rest] },
      { policy: { ...policy, declaredAt: at(5) } },
      { controls: [{ ...first, samples: first.samples.slice(1) }, ...rest] },
      {
        controls: [
          {
            ...first,
            samples: first.samples.map(sample => ({
              ...sample,
              firstFeedbackMs: 41,
            })),
          },
          ...rest,
        ],
      },
      {
        policy: {
          ...policy,
          surfaces: policy.surfaces.map(surface => ({
            ...surface,
            ceilings: { ...surface.ceilings, p95UsableStateMs: 301 },
          })),
        },
      },
    ];
    for (const patch of cases) {
      const trust = f.store({ ...f.bundle, ...patch });
      expect(() => loadTrustedSurfaceBaseline(f.root, trust, now)).toThrow();
    }
  });

  it('promotes trusted improvements by appending and keeps prior measurements immutable', () => {
    const f = fixture();
    const before = JSON.stringify(f.bundle);
    const runs = candidate(f.trust.commit, 35, 120);
    const proposal = promoteSurfaceBaseline(f.load(), runs, now);
    expect(JSON.stringify(f.bundle)).toBe(before);
    expect(proposal.history[0]).toEqual(f.bundle.history[0]);
    expect(proposal.policy).toEqual(f.bundle.policy);
    expect(proposal.history[1]!.parentDigest).toBe(
      surfaceEvidenceDigest(f.bundle.history[0])
    );
    const trust = f.store(proposal);
    const improved = loadTrustedSurfaceBaseline(f.root, trust, now);
    expect(
      compare(improved, candidate(candidateHead, 40, 140, 'next', 40))
    ).toMatchObject({
      status: 'fail',
      reasons: [expect.stringContaining('regression:')],
    });
    const nextRuns = candidate(candidateHead, 35, 120, 'next', 40);
    expect(compare(improved, nextRuns).status).toBe('pass');
    expect(() => promoteSurfaceBaseline(improved, nextRuns, now)).toThrow(
      'candidate head mismatch'
    );
    expect(readFileSync(join(f.root, 'baseline.json'), 'utf8')).toContain(
      'baseline-desktop'
    );
  });

  it('rejects history rewriting, missing history surfaces, and failed historical first attempts', () => {
    const f = fixture();
    const entry = f.bundle.history[0]!;
    const cases = [
      [{ ...entry, parentDigest: '0'.repeat(64) }],
      [{ ...entry, runs: entry.runs.slice(1) }],
      [
        {
          ...entry,
          runs: [
            { ...entry.runs[0]!, status: 'fail' as const },
            ...entry.runs.slice(1),
          ],
        },
      ],
      [],
    ];
    for (const history of cases) {
      const trust = f.store({ ...f.bundle, history });
      expect(() => loadTrustedSurfaceBaseline(f.root, trust, now)).toThrow();
    }
  });

  it('fails missing and malformed file evidence through the report entry point', () => {
    const f = fixture();
    const trustFile = join(f.root, 'host-trust.json');
    const candidateFile = join(f.root, 'candidate.json');
    const report = () =>
      runSurfaceComparison(
        f.root,
        trustFile,
        candidateFile,
        candidateHead,
        now
      );
    expect(report().status).toBe('fail');
    writeFileSync(trustFile, JSON.stringify(f.trust));
    writeFileSync(candidateFile, JSON.stringify({ runs: candidate() }));
    expect(report().status).toBe('pass');
    writeFileSync(candidateFile, '{}');
    expect(report().status).toBe('fail');
  });

  it('returns real CLI exit codes for passing, regressing, and missing evidence', () => {
    const offset = Date.now() - now;
    const shift = (value: string) =>
      new Date(Date.parse(value) + offset).toISOString();
    const shiftRuns = (runs: readonly SurfaceAttempt[]) =>
      runs.map(run => ({
        ...run,
        startedAt: shift(run.startedAt),
        completedAt: shift(run.completedAt),
      }));
    const f = fixture(bundle => ({
      ...bundle,
      policy: { ...bundle.policy, declaredAt: shift(bundle.policy.declaredAt) },
      controls: shiftRuns(bundle.controls),
      history: bundle.history.map(entry => ({
        ...entry,
        runs: shiftRuns(entry.runs),
      })),
    }));
    const trustFile = join(f.root, 'host-trust.json');
    const candidateFile = join(f.root, 'candidate.json');
    writeFileSync(trustFile, JSON.stringify(f.trust));
    const cli = (...args: string[]) =>
      spawnSync(
        process.execPath,
        [
          '--import',
          import.meta.resolve('tsx'),
          fileURLToPath(
            new URL('./performance-surface-compare.ts', import.meta.url)
          ),
          ...args,
        ],
        { cwd: f.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      );
    for (const [feedback, status] of [
      [35, 0],
      [45, 1],
    ]) {
      writeFileSync(
        candidateFile,
        JSON.stringify({ runs: shiftRuns(candidate(candidateHead, feedback)) })
      );
      const result = cli(trustFile, candidateFile, candidateHead);
      expect(result.status, result.stderr).toBe(status);
      expect(result.stdout, result.stderr).not.toBe('');
      expect(JSON.parse(result.stdout).status).toBe(
        status === 0 ? 'pass' : 'fail'
      );
    }
    expect(cli().status).toBe(1);
    expect(
      cli(trustFile, join(f.root, 'missing.json'), candidateHead).status
    ).toBe(1);
  });
});
