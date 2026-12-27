// api-budget: github-actions-token 240/hr - expected 24 release events/hour at ten baseline identity and evidence reads, with a bounded incident-only diagnosis.
import { createHash } from 'node:crypto';
import { appendFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import {
  createGitHubClient,
  GITHUB_API,
} from '../../packages/api-client/github.ts';
import { readJson } from '../../scripts/lib/github-json-read.mjs';
import { readMainArrival } from './production-continuity-arrival.mjs';

const staging = 'staging-controller.yml';
const production = 'production-controller.yml';
const workflows = [staging, production];
const shaPattern = /^[0-9a-f]{40}$/;
const terminalFailure =
  /^(failure|skipped|cancelled|timed_out|startup_failure|action_required|stale)$/;
const transient =
  /inspection.error|\bquota\b|rate.limit|runner.{0,32}(lost|offline|disconnect)|lost communication with the server/i;
const secretGuard =
  /SECRET_EXPOSURE|(?:secret|credential).{0,30}(?:detected|exposed|missing)/i;
const inspectionOnly = /categories=inspection-error:[1-9]\d*(?:;|$)/;
const testPattern = /[\w./-]+\.(?:spec|test)\.[cm]?[jt]sx?(?::\d+(?::\d+)?)?/i;
const ageThreshold = 45 * 60;

export function classifyFailure(run, jobs) {
  const errors = jobs
    .flatMap(job => job.errors.map(message => ({ job, message })))
    .filter(
      ({ message }) => !/^Process completed with exit code /.test(message)
    );
  const retry = errors.some(
    ({ message }) => secretGuard.test(message) && !inspectionOnly.test(message)
  )
    ? undefined
    : errors.find(({ message }) => transient.test(message));
  const test = errors.find(({ message }) => testPattern.test(message));
  const hold = errors.find(({ message }) =>
    /failed in the merge queue/i.test(message)
  );
  const exact = retry ?? test ?? hold ?? errors[0];
  const failedJob = exact?.job ?? jobs[0];
  const cause = retry
    ? 'transient-infrastructure'
    : hold
      ? 'merge-queue-check-hold'
      : run.conclusion === 'skipped'
        ? 'controller-skip'
        : jobs.some(job => /golden path/i.test(job.name))
          ? 'staging-gate'
          : jobs.some(job => /build|deploy/i.test(job.name))
            ? 'build-failure'
            : 'controller-failure';
  return {
    cause,
    jobId: failedJob?.id,
    gate: failedJob?.name,
    test: test?.message.match(testPattern)?.[0],
    detail:
      exact?.message ??
      `${run.workflow}: ${run.conclusion}; no failure annotation available`,
  };
}

export function planDrift({ commits, ageSeconds, generations, failure, run }) {
  if (commits === 0) return { state: 'current', action: 'promotion' };
  if (generations < 2 && !(ageSeconds > ageThreshold)) {
    return { state: 'catching-up', action: 'observe' };
  }
  // A production rerun without durable marker evidence is forbidden by the
  // Production Controller. Staging re-enters its ordinary release guards.
  const action =
    failure?.cause === 'transient-infrastructure' &&
    failure.jobId &&
    run.workflow === staging &&
    run.run_attempt === 1
      ? 'rerun-job'
      : 'file-repair';
  return { state: 'production-stale', action, alert: ageSeconds >= 7200 };
}

export function blockerReceipt({ run, failure, owner, repository }) {
  const stage = run?.workflow ?? 'unknown-stage';
  const configGeneration = run?.configGeneration ?? 'unknown';
  const gate =
    [failure?.gate, failure?.test?.split(':')[0]].filter(Boolean).join(' / ') ||
    'unknown-gate';
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([stage, configGeneration, gate]))
    .digest('hex')
    .slice(0, 16);
  return {
    fingerprint,
    stage,
    configGeneration,
    gate,
    cause: failure?.cause ?? 'unknown-cause',
    owner: owner ?? 'Gem (release operations)',
    evidence: {
      runId: run?.id ?? null,
      attempt: run?.run_attempt ?? null,
      generation: run?.generation ?? null,
      jobId: failure?.jobId ?? null,
      at: run?.updated_at ?? null,
      detail:
        repository && failure?.jobId
          ? `https://github.com/${repository}/actions/runs/${run.id}/job/${failure.jobId}`
          : (failure?.detail ?? 'Failure evidence unavailable'),
    },
  };
}

function readRun(run, workflow, repository) {
  const match =
    /^(?:Production Controller )?([0-9a-f]{40}) from CI \d+ attempt \d+$/.exec(
      run.display_title
    );
  if (
    !match ||
    run.event !== 'workflow_run' ||
    run.head_branch !== 'main' ||
    run.head_repository?.full_name !== repository ||
    run.path !== `.github/workflows/${workflow}` ||
    !Number.isSafeInteger(run.id) ||
    !Number.isSafeInteger(run.run_attempt)
  )
    return null;
  return { ...run, workflow, generation: match[1] };
}

export async function observeDrift({
  api,
  build,
  repository,
  token,
  arrival = readMainArrival,
  now = new Date(),
}) {
  const [liveSha, stagingSha, main] = await Promise.all([
    build('https://jov.ie/api/health/build-info'),
    build('https://staging.jov.ie/api/health/build-info').catch(() => null),
    api('commits/main'),
  ]);
  if (!shaPattern.test(liveSha ?? '') || !shaPattern.test(main.sha ?? '')) {
    throw new Error('Production drift: exact deployed or main SHA unavailable');
  }
  const compare = async target => {
    if (!shaPattern.test(target ?? ''))
      return { commits: null, ageSeconds: null };
    if (target === liveSha) return { commits: 0, ageSeconds: 0 };
    const range = await api(`compare/${liveSha}...${target}`);
    if (range.status === 'behind' && target !== main.sha)
      return { commits: 0, ageSeconds: 0 };
    if (
      range.status !== 'ahead' ||
      range.merge_base_commit?.sha !== liveSha ||
      !Number.isSafeInteger(range.ahead_by) ||
      range.ahead_by < 1 ||
      !Array.isArray(range.commits)
    ) {
      return { commits: null, ageSeconds: null };
    }
    const seen = await arrival({
      compare: range,
      liveSha,
      mainSha: target,
      repository,
      token,
      now,
      githubApiUrl: GITHUB_API,
      fetchImpl: fetch,
      timeoutMs: 10_000,
      staleAfterSeconds: ageThreshold,
    });
    return {
      commits: range.ahead_by,
      ageSeconds: seen.ok ? seen.unshippedAgeSeconds : null,
      ageUnknownReason: seen.ok ? undefined : seen.reason,
      range: range.commits,
    };
  };

  const [mainLag, stagingLag] = await Promise.all([
    compare(main.sha),
    compare(stagingSha).catch(() => ({ commits: null, ageSeconds: null })),
  ]);
  const metrics = [
    ['main', mainLag],
    ['staging', stagingLag],
  ].map(([against, lag]) => ({
    against,
    production_lag_commits: lag.commits,
    production_lag_minutes:
      lag.ageSeconds === null ? null : lag.ageSeconds / 60,
  }));
  if (mainLag.commits === null)
    throw new Error('Production drift: main lineage unavailable');

  const unshipped = new Set(mainLag.range?.map(commit => commit.sha));
  const ledgers = await Promise.all(
    workflows.map(async workflow => {
      const data = await api(
        `actions/workflows/${workflow}/runs?branch=main&status=completed&per_page=50`
      );
      return data.workflow_runs
        .map(run => readRun(run, workflow, repository))
        .filter(Boolean);
    })
  );
  const runs = ledgers.flat();
  const liveProductionRun = runs
    .filter(
      run =>
        run.generation === liveSha &&
        run.workflow === production &&
        run.conclusion !== 'skipped'
    )
    .sort((a, b) => b.id - a.id)[0];
  const candidates = runs
    .filter(
      run =>
        (unshipped.has(run.generation) || run.id === liveProductionRun?.id) &&
        terminalFailure.test(run.conclusion)
    )
    .sort((a, b) => a.id - b.id);
  const generations = new Set(candidates.map(run => run.generation)).size;
  const signals = {
    commits: mainLag.commits,
    ageSeconds: mainLag.ageSeconds,
    generations,
  };
  const threshold = planDrift(signals);
  // Generations that can still hold a blocker open: everything production has
  // not taken yet, plus the live one, whose own checks can fail after promotion.
  const openGenerations = [...unshipped, liveSha];
  if (!candidates.length && threshold.state === 'current')
    return { metrics, plan: threshold, openGenerations };
  if (threshold.action === 'observe' && !candidates.length) {
    if (mainLag.ageSeconds === null) {
      return {
        metrics,
        plan: { state: 'unknown', action: 'observe' },
        unknownReason: mainLag.ageUnknownReason,
      };
    }
    return { metrics, plan: threshold, openGenerations };
  }

  // Inspect the most recent failed generation. A concrete staging failure
  // takes precedence over the dependent production skip for that SHA.
  const latest = candidates.at(-1);
  const run =
    candidates.findLast(
      candidate =>
        candidate.generation === latest?.generation &&
        candidate.conclusion !== 'skipped'
    ) ?? latest;
  const readFailure = async failed => {
    const { jobs } = await api(
      `actions/runs/${failed.id}/attempts/${failed.run_attempt}/jobs?per_page=100`
    );
    const red = await Promise.all(
      jobs
        .filter(
          job =>
            terminalFailure.test(job.conclusion) && job.conclusion !== 'skipped'
        )
        .map(async job => {
          const annotations = await api(
            `check-runs/${job.id}/annotations?per_page=100`
          );
          return {
            ...job,
            errors: annotations
              .filter(annotation => annotation.annotation_level === 'failure')
              .map(annotation =>
                testPattern.test(annotation.path ?? '')
                  ? `${annotation.path}:${annotation.start_line}: ${annotation.message}`
                  : annotation.message
              ),
          };
        })
    );
    return classifyFailure(failed, red);
  };
  const failure = run
    ? await readFailure(run)
    : {
        cause: 'controller-skip',
        detail: 'No completed failed controller for the unshipped range',
      };
  const plan = planDrift({ ...signals, run, failure });
  let firstBad = run;
  let firstFailure = failure;
  if (plan.action === 'file-repair' && failure.test) {
    for (const candidate of candidates) {
      if (
        candidate.workflow !== run.workflow ||
        candidate.conclusion === 'skipped'
      )
        continue;
      const prior =
        candidate.id === run.id ? failure : await readFailure(candidate);
      if (
        prior.test?.split(':')[0] === failure.test.split(':')[0] &&
        prior.gate === failure.gate &&
        prior.cause === failure.cause &&
        candidate.configGeneration === run.configGeneration
      ) {
        firstBad = candidate;
        firstFailure = prior;
        break;
      }
    }
  }
  const pulls =
    plan.action === 'file-repair' && firstBad
      ? await api(`commits/${firstBad.generation}/pulls`)
      : [];
  const firstBadPr = pulls.find(
    pr => pr.merge_commit_sha === firstBad.generation && pr.base?.ref === 'main'
  )?.html_url;
  const owner = pulls.find(
    pr =>
      pr.merge_commit_sha === firstBad?.generation && pr.base?.ref === 'main'
  )?.user?.login;
  const blocker = firstFailure.jobId
    ? blockerReceipt({
        run: firstBad,
        failure: firstFailure,
        owner,
        repository,
      })
    : null;
  return {
    metrics,
    plan,
    run: run && {
      id: run.id,
      attempt: run.run_attempt,
      workflow: run.workflow,
      generation: run.generation,
    },
    failure,
    repairFingerprint: blocker?.fingerprint,
    blocker,
    firstBadPr,
    firstBadSha: firstBad?.generation,
    openGenerations,
  };
}

async function runCli() {
  const env = process.env;
  const repository = env.GITHUB_REPOSITORY ?? 'JovieInc/Jovie';
  const token = env.GH_TOKEN;
  if (!token) throw new Error('Production drift requires a GitHub read token');
  const github = createGitHubClient({ token });
  let reads = 0;
  const api = async route => {
    if (++reads > 78) throw new Error('Production drift read budget exhausted');
    const response = await github.rest(
      'GET',
      `repos/${repository}/${route}`,
      undefined,
      {
        priority: 'default',
        maxAttempts: 1,
        timeoutMs: 10_000,
      }
    );
    if (response.status !== 200) {
      throw new Error(
        `Production drift GitHub read returned HTTP ${response.status}: ${route}`
      );
    }
    return response.json();
  };
  const build = async url => {
    const response = await readJson(fetch, url, {
      'Cache-Control': 'no-cache, no-store',
    });
    if (!response.ok)
      throw new Error(`Build identity unavailable: ${response.reason}`);
    return response.body?.commitSha;
  };
  const receipt = await observeDrift({ api, build, repository, token }).catch(
    () => ({
      metrics: [],
      plan: { state: 'unknown', action: 'observe' },
      unknownReason: 'release-evidence-unavailable',
    })
  );
  const { plan, failure } = receipt;
  // Annotations are untrusted. Write to a receipt rather than interpreting
  // their contents as GitHub workflow commands or shell input.
  const summary = receipt.metrics
    .map(
      metric =>
        `| ${metric.against} | ${metric.production_lag_commits ?? 'unknown'} | ${metric.production_lag_minutes?.toFixed(1) ?? 'unknown'} |`
    )
    .join('\n');
  if (env.GITHUB_STEP_SUMMARY) {
    await appendFile(
      env.GITHUB_STEP_SUMMARY,
      `### Production drift\n\n| Compared with | production_lag_commits | production_lag_minutes |\n|---|---:|---:|\n${summary}\n\n${plan.state} · ${failure?.cause ?? receipt.unknownReason ?? 'release progress'} · ${plan.action}\n`
    );
  }
  if (env.GITHUB_OUTPUT)
    await appendFile(
      env.GITHUB_OUTPUT,
      `stale=${plan.state === 'production-stale'}\nalert=${Boolean(plan.alert)}\nhas_blocker=${Boolean(receipt.blocker)}\n`
    );
  if (env.RUNNER_TEMP)
    await writeFile(
      `${env.RUNNER_TEMP}/production-drift.json`,
      JSON.stringify(
        { observedAt: new Date().toISOString(), ...receipt },
        null,
        2
      )
    );
  console.log(
    JSON.stringify({
      metrics: receipt.metrics,
      plan,
      unknownReason: receipt.unknownReason,
    })
  );
  if (plan.state === 'unknown') {
    console.log(
      `::warning title=Production drift evidence unknown::${receipt.unknownReason}`
    );
  }
  if (plan.state === 'production-stale') {
    console.log(
      `::warning title=production-stale::${failure.cause}; proposed action: ${plan.action}`
    );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await runCli();
}
