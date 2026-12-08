import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseQueueHeadPullRequestNumber } from './merge-group-admission.mjs';

/**
 * @param {{
 *   repository: string,
 *   headRef: string,
 *   headSha: string,
 *   lsRemote?: (args: { repository: string, ref: string, token?: string }) => { status: number | null, stdout: string, stderr: string },
 *   token?: string,
 * }} input
 */
export function evaluateMergeGroupLiveRef({
  repository,
  headRef,
  headSha,
  lsRemote = defaultLsRemote,
  token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN,
}) {
  const prNumber = parseQueueHeadPullRequestNumber(headRef);
  const shortRef = String(headRef).replace(/^refs\/heads\//, '');
  const remoteResult = lsRemote({ repository, ref: headRef, token });
  if (remoteResult.status === 2) {
    return {
      live: false,
      prNumber,
      reason: 'queue_ref_deleted',
    };
  }
  if (remoteResult.status !== 0) {
    throw new Error(
      `queue ref lookup failed (status ${remoteResult.status}): ${remoteResult.stderr || remoteResult.stdout}`
    );
  }
  const remoteSha = remoteResult.stdout.trim().split(/\s+/)[0];
  if (!remoteSha || remoteSha !== headSha) {
    return {
      live: false,
      prNumber,
      reason: remoteSha ? 'queue_ref_moved' : 'queue_ref_missing',
    };
  }
  return { live: true, prNumber, reason: 'queue_ref_current', shortRef };
}

function defaultLsRemote({ repository, ref, token }) {
  const server = process.env.GITHUB_SERVER_URL || 'https://github.com';
  const url = `${server}/${repository}`;
  const refArg = ref.startsWith('refs/heads/') ? ref : `refs/heads/${ref}`;
  const args = ['ls-remote', '--exit-code', url, refArg];
  const env = { ...process.env };
  if (token) {
    env.GIT_CONFIG_COUNT = '1';
    env.GIT_CONFIG_KEY_0 = `http.${server}/.extraheader`;
    env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`;
  }
  const result = spawnSync('git', args, {
    encoding: 'utf8',
    env,
  });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

function writeGithubOutput(fields) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  for (const [key, value] of Object.entries(fields)) {
    appendFileSync(outputPath, `${key}=${value}\n`);
  }
}

export async function runCli() {
  const repository = process.env.GITHUB_REPOSITORY;
  const headRef = process.env.GITHUB_REF;
  const headSha = process.env.GITHUB_SHA;
  if (!repository || !headRef || !headSha) {
    throw new Error(
      'GITHUB_REPOSITORY, GITHUB_REF, and GITHUB_SHA are required'
    );
  }
  const verdict = evaluateMergeGroupLiveRef({ repository, headRef, headSha });
  writeGithubOutput({
    live: verdict.live ? 'true' : 'false',
    pr_number: String(verdict.prNumber),
    reason: verdict.reason,
  });
  if (verdict.live) {
    console.log(
      `Merge-group queue ref is live for PR #${verdict.prNumber} at ${headSha.slice(0, 8)}.`
    );
    return;
  }
  console.log(
    `::notice::Merge-group run superseded (${verdict.reason}); queue ref ${headRef} is not current — heavy lanes must not start.`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  runCli().catch(error => {
    console.error(`::error::${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
