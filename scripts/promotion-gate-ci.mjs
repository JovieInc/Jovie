#!/usr/bin/env node
// CI glue for the pre-promotion journey gate (extends promotion-journey-gate.mjs).
//   resolve-base --inspect inspect.json
//                (--build-info-url https://... | --build-info build-info.json)
//     Prints the live production SHA. `vercel inspect --format=json` has no
//     commit field (printJson is id/url/readyState/target plus builds). The
//     SHA comes from https://jov.ie/api/health/build-info and is accepted
//     only when that deploymentId is the READY production inspect id.
//     An unresolved SHA prints nothing and a ::error:: reason; the range
//     grader then fail-closes. Exit 0 so the gate still records the block.
//     --build-info-url reads the receipt here. The performance gate spends the
//     runner's per-IP firewall allowance (600 /api/ requests per fixed 600 s
//     window) minutes earlier, so a 429 is retried until that window must have
//     reset (JOV-17681). A 5xx or transport failure gets a shorter bound. Any
//     other answer, including a 200 that is not a usable receipt, is final.
//   range --base <deployedSha> --candidate <sha> --out range.json
//     Grades the full deployed..candidate range. Any failure to resolve the
//     base or the changed paths writes an unknown (fail-closed) artifact.
//   fetch-evidence --repo owner/name --candidate <sha> --out-dir dir
//                  [--range range.json --wait-seconds n]
//                  [--defer-in-flight true]
//     Downloads the Golden Path evidence artifact for the exact candidate SHA.
//     Finding nothing is not an error here; the gate blocks on missing evidence.
//     Golden Path runs beside main CI in golden-path.yml (JOV-16161), so a
//     fast staging generation can reach this gate first. When a Golden Path run for the candidate is still queued or
//     running, it polls for at most --wait-seconds and logs every wait. With
//     no run in flight it stops at once, so a missing run still blocks.
//     --defer-in-flight true with a spent wait budget writes out-dir/.deferred
//     instead of treating an in-flight run as missing, so a wait-0 preflight
//     can fail-fast on idle/red evidence without racing a still-running walk.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { runGh, splitIncluded } from '../packages/api-client/gh.ts';
import { gradeReleaseRange } from './lib/release-range-risk.mjs';

const SHA = /^[0-9a-f]{40}$/;
const DEPLOYMENT_ID = /^dpl_[A-Za-z0-9]+$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const RUN_ID = /^[1-9][0-9]*$/;
export const evidenceArtifactName = sha => `journey-evidence-${sha}`;
export const EVIDENCE_LIST_PAGE = 100;
export const GOLDEN_PATH_WORKFLOW = 'golden-path.yml';
export const EVIDENCE_POLL_MS = 30_000;
export const MAX_EVIDENCE_WAIT_SECONDS = 15 * 60;
export const RATE_LIMIT_WAIT_MS = 630_000;
export const TRANSIENT_WAIT_MS = 60_000;
export const BUILD_INFO_MAX_PAUSE_MS = 30_000;

function jsonObject(text) {
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Same extraction as promote-production-deployment.sh, then the same projection. */
export function projectInspectDeployment(raw) {
  const text = String(raw ?? '');
  const candidates = [];
  const trimmed = text.trim();
  if (trimmed) candidates.push(trimmed);
  const prefixedAt = text.search(/^> /m);
  if (prefixedAt >= 0)
    candidates.push(text.slice(prefixedAt).replace(/^> /, ''));
  const braceAt = text.search(/^\s*\{/m);
  if (braceAt >= 0) candidates.push(text.slice(braceAt));
  for (const candidate of candidates) {
    const parsed = jsonObject(candidate);
    if (!parsed) continue;
    const { id, url, readyState, target } = parsed;
    if (
      typeof id !== 'string' ||
      typeof readyState !== 'string' ||
      typeof target !== 'string'
    )
      continue;
    return {
      id,
      url: typeof url === 'string' ? url : '',
      readyState,
      target,
    };
  }
  return null;
}

/**
 * Bind the public build-info receipt to the alias inspect id.
 * `.meta.githubCommitSha` is ignored even when a caller left it on the document.
 */
export function bindLiveProductionSha({ inspect, buildInfo }) {
  if (!inspect || !DEPLOYMENT_ID.test(inspect.id ?? ''))
    return {
      sha: '',
      reason:
        'vercel inspect did not contain a deployment id, readyState, and target',
    };
  if (String(inspect.readyState).toUpperCase() !== 'READY')
    return {
      sha: '',
      reason: `vercel inspect readyState is ${inspect.readyState}`,
    };
  if (String(inspect.target).toLowerCase() !== 'production')
    return { sha: '', reason: `vercel inspect target is ${inspect.target}` };
  if (!buildInfo || typeof buildInfo !== 'object' || Array.isArray(buildInfo))
    return { sha: '', reason: 'production build-info was not valid JSON' };
  const sha =
    typeof buildInfo.commitSha === 'string' ? buildInfo.commitSha : '';
  if (!SHA.test(sha))
    return {
      sha: '',
      reason: 'production build-info commitSha is not 40 hex characters',
    };
  if (buildInfo.deploymentId !== inspect.id)
    return {
      sha: '',
      reason:
        'production build-info deploymentId does not match the inspect id',
    };
  if (buildInfo.environment !== 'production')
    return {
      sha: '',
      reason: 'production build-info environment is not production',
    };
  return { sha, reason: '' };
}

/** One build-info read. `failure` is empty only for a 2xx answer. */
export function readBuildInfoOnce(url, spawn = spawnSync) {
  const r = spawn(
    'curl',
    [
      '--fail',
      '--silent',
      '--connect-timeout',
      '5',
      '--max-time',
      '15',
      '--write-out',
      '%{stderr}%{http_code} %header{x-vercel-mitigated}',
      url,
    ],
    { encoding: 'utf8' }
  );
  if (r.status === 0)
    return { body: String(r.stdout ?? ''), failure: '', waitMs: 0 };
  // Exit 22 is --fail's HTTP error. Anything else never got a whole answer.
  if (r.status !== 22)
    return {
      body: '',
      failure: `no complete HTTP response (curl exit ${r.status})`,
      waitMs: TRANSIENT_WAIT_MS,
    };
  const [status = '', mitigated = ''] = String(r.stderr ?? '')
    .trim()
    .split(/\s+/);
  let waitMs = 0;
  if (status === '429' && mitigated !== 'challenge')
    waitMs = RATE_LIMIT_WAIT_MS;
  else if (status.startsWith('5')) waitMs = TRANSIENT_WAIT_MS;
  return {
    body: '',
    failure: `HTTP ${status}${mitigated ? ` (x-vercel-mitigated: ${mitigated})` : ''}`,
    waitMs,
  };
}

/** Retries only a failure that time can clear, for at most that failure's bound. */
export async function awaitBuildInfo({
  read,
  sleep = ms => new Promise(done => setTimeout(done, ms)),
  now = () => Date.now(),
  log = message => console.error(message),
}) {
  const startedAt = now();
  for (let attempt = 1; ; attempt += 1) {
    const { body, failure, waitMs } = read();
    if (!failure) return { body, reason: '' };
    const elapsed = now() - startedAt;
    const left = waitMs - elapsed;
    if (left <= 0)
      return {
        body: '',
        reason: `production build-info is unavailable: ${failure} after ${attempt} read${attempt === 1 ? '' : 's'} in ${Math.round(elapsed / 1000)}s`,
      };
    const pause = Math.min(
      1000 * 2 ** (attempt - 1),
      BUILD_INFO_MAX_PAUSE_MS,
      left
    );
    log(
      `::notice::production build-info read ${attempt} failed: ${failure}; retrying in ${Math.ceil(pause / 1000)}s, ${Math.ceil(left / 1000)}s of the wait left.`
    );
    await sleep(pause);
  }
}

export function buildGitFetchInvocation(base, candidate, env = process.env) {
  if (!SHA.test(base ?? '') || !SHA.test(candidate ?? '')) return null;
  const repo = env.GITHUB_REPOSITORY || env.REPO || '';
  if (!REPO.test(repo)) return null;
  const token = env.GH_TOKEN || env.GITHUB_TOKEN || '';
  if (!token) return null;
  const header = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;
  const configKey = `http.https://github.com/${repo}.git.extraheader`;
  return {
    args: [
      '-c',
      'http.extraheader=',
      '-c',
      `${configKey}=`,
      `--config-env=${configKey}=JOVIE_GIT_AUTH_HEADER`,
      'fetch',
      '--quiet',
      '--no-tags',
      '--depth=1',
      `https://github.com/${repo}.git`,
      base,
      candidate,
    ],
    env: {
      ...env,
      JOVIE_GIT_AUTH_HEADER: header,
      GIT_TERMINAL_PROMPT: '0',
    },
  };
}

export function diffNameOnly(base, candidate, spawn = spawnSync) {
  const diff = spawn('git', ['diff', '--name-only', `${base}..${candidate}`], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (diff.status !== 0) return null;
  return String(diff.stdout ?? '')
    .split('\n')
    .filter(Boolean);
}

export function changedPaths(
  base,
  candidate,
  env = process.env,
  spawn = spawnSync
) {
  const plan = buildGitFetchInvocation(base, candidate, env);
  if (!plan) return null;
  const fetch = spawn('git', plan.args, { encoding: 'utf8', env: plan.env });
  if (fetch.status !== 0) {
    console.error('git fetch of the release range failed');
    return null;
  }
  const paths = diffNameOnly(base, candidate, spawn);
  if (!paths) console.error('git diff of the release range failed');
  return paths;
}

export function evidenceListPath(repo, candidate) {
  if (!REPO.test(repo ?? '') || !SHA.test(candidate ?? '')) return null;
  const name = encodeURIComponent(evidenceArtifactName(candidate));
  return `repos/${repo}/actions/artifacts?name=${name}&per_page=${EVIDENCE_LIST_PAGE}`;
}

export function unexpiredEvidenceRunIds(payload, candidate) {
  const artifacts = Array.isArray(payload?.artifacts) ? payload.artifacts : [];
  const seen = new Set();
  const ids = [];
  const ranked = artifacts
    .filter(
      artifact =>
        artifact &&
        artifact.expired === false &&
        artifact.workflow_run?.head_sha === candidate &&
        RUN_ID.test(String(artifact.workflow_run?.id ?? ''))
    )
    .sort((a, b) =>
      String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))
    );
  for (const artifact of ranked) {
    const id = String(artifact.workflow_run.id);
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export function goldenPathRunsPath(repo, candidate) {
  if (!REPO.test(repo ?? '') || !SHA.test(candidate ?? '')) return null;
  return `repos/${repo}/actions/workflows/${GOLDEN_PATH_WORKFLOW}/runs?branch=main&head_sha=${candidate}&per_page=100`;
}

// A later timeout can leave an older green artifact behind. Only a
// completed main attempt can supply evidence. Live comparisons can fail
// during a price change. The gate grades both journey receipts separately.
function latestMainRun(payload, candidate) {
  if (!Array.isArray(payload?.workflow_runs)) return null;
  return payload.workflow_runs
    .filter(
      run =>
        run?.head_sha === candidate &&
        run.head_branch === 'main' &&
        ['push', 'workflow_dispatch'].includes(run.event)
    )
    .sort(
      (a, b) =>
        Date.parse(b.run_started_at ?? b.created_at) -
          Date.parse(a.run_started_at ?? a.created_at) || b.id - a.id
    )[0];
}

/**
 * Evidence run ids for the candidate, waiting a bounded time for a Golden
 * Path run that is still in flight. Every read failure counts as "nothing
 * listed": the loop never waits on a run it cannot see.
 */
export async function awaitEvidenceRunIds({
  candidate,
  listArtifacts,
  listRuns,
  waitMs,
  pollMs = EVIDENCE_POLL_MS,
  sleep = ms => new Promise(done => setTimeout(done, ms)),
  now = () => Date.now(),
  log = message => console.error(message),
  deferInFlight = false,
}) {
  const deadline = now() + Math.max(0, waitMs);
  for (;;) {
    const run = latestMainRun(await listRuns(), candidate);
    if (!run || !RUN_ID.test(String(run.id)))
      return { runIds: [], reason: 'no-run-in-flight' };
    if (run.status === 'completed') {
      if (!['success', 'failure'].includes(run.conclusion))
        return { runIds: [], reason: 'unsuccessful-run' };
      const payload = await listArtifacts();
      const artifacts = Array.isArray(payload?.artifacts)
        ? payload.artifacts.filter(
            a =>
              a?.name === evidenceArtifactName(candidate) &&
              a.workflow_run?.id === run.id &&
              Date.parse(a.created_at) >= Date.parse(run.run_started_at)
          )
        : [];
      const runIds = unexpiredEvidenceRunIds({ artifacts }, candidate);
      return runIds.length
        ? { runIds, waited: now() > deadline - waitMs }
        : { runIds, reason: 'missing-evidence' };
    }
    const left = deadline - now();
    if (left <= 0)
      return {
        runIds: [],
        reason: deferInFlight ? 'deferred-in-flight' : 'wait-budget-spent',
      };
    const pause = Math.min(pollMs, left);
    log(
      `::notice::Waiting for Golden Path evidence for ${candidate}: run ${run.id} is ${run.status}; ${Math.ceil(left / 1000)}s of the wait left.`
    );
    await sleep(pause);
  }
}

function waitSeconds(raw) {
  const n = Number(raw ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.floor(n), MAX_EVIDENCE_WAIT_SECONDS);
}

async function gh(args) {
  const r = await runGh(args, { priority: 'deploy' });
  if (r.code !== 0) return null;
  return args[0] === 'api'
    ? (splitIncluded(r.stdout)?.body ?? r.stdout)
    : r.stdout;
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

export async function main(argv) {
  const sub = argv[0];
  const o = {};
  for (let i = 1; i < argv.length; i += 2)
    o[argv[i].replace(/^--/, '')] = argv[i + 1];
  if (sub === 'resolve-base') {
    const inspect = projectInspectDeployment(readText(o.inspect));
    const url = o['build-info-url'];
    const receipt = url
      ? await awaitBuildInfo({ read: () => readBuildInfoOnce(url) })
      : { body: readText(o['build-info']), reason: '' };
    const bound = receipt.reason
      ? { sha: '', reason: receipt.reason }
      : bindLiveProductionSha({ inspect, buildInfo: jsonObject(receipt.body) });
    if (!bound.sha) console.error(`::error::${bound.reason}`);
    else console.error(`live production ${bound.sha} deployment ${inspect.id}`);
    if (bound.sha) console.log(bound.sha);
    return 0;
  }
  if (sub === 'range') {
    const range = gradeReleaseRange({
      baseDeployedSha: o.base,
      candidateSha: o.candidate,
      paths: changedPaths(o.base, o.candidate),
    });
    writeFileSync(o.out, `${JSON.stringify(range, null, 2)}\n`);
    console.log(
      `range ${o.base}..${o.candidate}: unknown=${range.unknown} auth=${range.affects.auth} billing=${range.affects.billing}`
    );
    return 0;
  }
  if (sub === 'fetch-evidence') {
    mkdirSync(o['out-dir'], { recursive: true });
    const name = evidenceArtifactName(o.candidate);
    const path = evidenceListPath(o.repo, o.candidate);
    if (!path) {
      console.error(
        `no unexpired ${name} artifact for candidate ${o.candidate ?? ''}`
      );
      return 0;
    }
    const waitMs = waitSeconds(o['wait-seconds']) * 1000;
    const runsPath = goldenPathRunsPath(o.repo, o.candidate);
    const { runIds, reason } = await awaitEvidenceRunIds({
      candidate: o.candidate,
      waitMs,
      deferInFlight: o['defer-in-flight'] === 'true',
      listArtifacts: async () => jsonObject((await gh(['api', path])) ?? ''),
      listRuns: async () => jsonObject((await gh(['api', runsPath])) ?? ''),
    });
    if (runIds.length === 0) {
      if (reason === 'deferred-in-flight') {
        writeFileSync(`${o['out-dir']}/.deferred`, `${reason}\n`);
        console.error(
          `::notice::Golden Path is still in flight for ${o.candidate}; deferring to the wait-900 gate.`
        );
        return 0;
      }
      // The journey gate below blocks on missing evidence; say why, loudly.
      console.error(
        `no unexpired ${name} artifact for candidate ${o.candidate} (${reason})`
      );
      return 0;
    }
    for (const runId of runIds) {
      const dir = `${o['out-dir']}/${runId}`;
      const got = await gh([
        'run',
        'download',
        runId,
        '--repo',
        o.repo,
        '-n',
        name,
        '-D',
        dir,
      ]);
      if (got !== null) console.log(`fetched ${name} from run ${runId}`);
    }
    return 0;
  }
  console.error(
    'usage: promotion-gate-ci.mjs resolve-base|range|fetch-evidence ...'
  );
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`)
  process.exit(await main(process.argv.slice(2)));
