// api-budget: github-actions-token 50/hr - up to five reads per staging deploy, ten deploys per hour.

import { execFileSync } from 'node:child_process';
import { appendFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ghStdoutBytes, runGh } from '../../packages/api-client/gh.ts';

export const origin = 'https://staging.jov.ie';
export async function live(fetchImpl = fetch) {
  const response = await fetchImpl(origin + '/api/health/build-info', {
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Build not looked at, HTTP ' + response.status);
  const { commitSha, deploymentId, environment } = await response.json();
  if (
    environment !== 'preview' ||
    !/^[a-f0-9]{40}$/.test(commitSha) ||
    !/^dpl_[A-Za-z0-9]+$/.test(deploymentId)
  )
    throw Error('Unverified staging identity');
  return { commitSha, deploymentId };
}
export const superseded = (target, current) =>
  target.commitSha !== current.commitSha ||
  target.deploymentId !== current.deploymentId;

// Unknown paths and truncated comparisons always get a look.
export function canSkip({ status, files }) {
  const safe = p =>
    /^(?:docs\/|apps\/(?:ios|desktop|macos)\/|\.claude\/|\.github\/(?:ISSUE_TEMPLATE|PULL_REQUEST_TEMPLATE)\/|(?:README|AGENTS|CLAUDE)\.md$|apps\/web\/tests\/(?!e2e\/utils\/heading-line-limits\.ts))/.test(
      p
    );
  return (
    ['ahead', 'identical'].includes(status) &&
    files?.length < 300 &&
    files.every(
      f =>
        safe(f.filename) && (!f.previous_filename || safe(f.previous_filename))
    )
  );
}

async function resolve() {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_OUTPUT: output,
    GITHUB_STEP_SUMMARY: summary,
    APP_SHA,
    ARTIFACT_ID,
  } = process.env;
  const api = async path => {
    const args = ['api', 'repos/' + repo + '/' + path];
    const result = await runGh(args, { priority: 'report', maxWaitMs: 5000 });
    if (result.deferred) process.exit(75);
    if (result.code !== 0) throw Error(result.stderr);
    return ghStdoutBytes(result.stdout, args);
  };
  const json = async path => JSON.parse((await api(path)).toString());
  const current = await live();
  if (ARTIFACT_ID) {
    const zip = await api('actions/artifacts/' + ARTIFACT_ID + '/zip');
    const file = process.env.RUNNER_TEMP + '/staging-look.zip';
    writeFileSync(file, zip);
    const receipt = JSON.parse(
      execFileSync('unzip', ['-p', file, 'staging-deployment-receipt.json'], {
        encoding: 'utf8',
      })
    );
    if (
      superseded(
        { commitSha: APP_SHA, deploymentId: receipt.deploymentId },
        current
      )
    ) {
      appendFileSync(summary, '## Superseded before the look\n');
      appendFileSync(output, 'superseded=true\n');
      throw Error('superseded');
    }
  }
  const { commitSha: sha, deploymentId } = current;
  appendFileSync(output, 'sha=' + sha + '\ndeployment=' + deploymentId + '\n');
  const { artifacts } = await json(
    'actions/artifacts?name=staging-look-full&per_page=100'
  );
  for (const artifact of artifacts
    .filter(a => !a.expired && a.workflow_run?.head_branch === 'main')
    .slice(0, 1)) {
    const run = await json('actions/runs/' + artifact.workflow_run.id);
    if (
      run.path !== '.github/workflows/staging-look.yml' ||
      run.head_repository?.full_name !== repo ||
      !['workflow_run', 'workflow_dispatch'].includes(run.event)
    )
      continue;
    const { jobs } = await json('actions/runs/' + run.id + '/jobs');
    const previous = jobs
      .map(j => /^Look at ([a-f0-9]{40})$/.exec(j.name)?.[1])
      .find(Boolean);
    if (!previous) continue;
    appendFileSync(output, 'previous=' + run.id + '\n');
    if (
      previous === sha ||
      canSkip(await json('compare/' + previous + '...' + sha + '?per_page=1'))
    ) {
      appendFileSync(
        summary,
        '## Skipped staging look\nNo public page inputs changed from the last complete look at ' +
          previous +
          ' to ' +
          sha +
          '.\n'
      );
      return;
    }
    break;
  }
  appendFileSync(output, 'look=true\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await resolve();
