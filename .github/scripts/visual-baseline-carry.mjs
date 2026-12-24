#!/usr/bin/env node
// api-budget: github-actions-token 20/hr - one comment list plus one post or edit per homepage-snapshot PR run, no retries beyond runGh policy.
// JOV-17939: a PR that changes a snapshotted page must carry its new picture.
// summary: job summary + error annotation naming the adopt command.
// comment: one sticky PR comment, posted on failure and marked resolved on pass.
const MARKER = '<!-- visual-baseline-carry -->';

export function adoptCommand(runId, attempt = '1') {
  return `node scripts/visual-baseline-adopt.mjs ${runId}${String(attempt) === '1' ? '' : ` --attempt ${attempt}`}`;
}

export function failureBody({ repository, runId, attempt }) {
  return [
    MARKER,
    '### Homepage snapshot does not match the committed picture',
    '',
    'This PR changes a snapshotted homepage surface, and its render differs from the committed baseline. The merge queue compares against the same baseline and will eject this PR until the PR carries the new picture.',
    '',
    'If the change is intended, adopt the CI render and commit it:',
    '',
    '```sh',
    adoptCommand(runId, attempt),
    'git add apps/web/tests/e2e/__snapshots__ && git commit -m "test(visual): adopt homepage baseline"',
    '```',
    '',
    `If it is not intended, fix the page. Run: https://github.com/${repository}/actions/runs/${runId}/attempts/${attempt}`,
  ].join('\n');
}

export function resolvedBody({ repository, runId, attempt }) {
  return [
    MARKER,
    '### Homepage snapshot matches',
    '',
    `The homepage render matches the committed baseline as of https://github.com/${repository}/actions/runs/${runId}/attempts/${attempt}.`,
  ].join('\n');
}

async function api(path, { method = 'GET', body } = {}) {
  const { runGh } = await import('../../packages/api-client/gh.ts');
  const args = ['api', '--method', method, path.replace(/^\//u, '')];
  if (body) args.push('-f', `body=${body.body}`);
  const result = await runGh(args, { priority: 'report', maxWaitMs: 5_000 });
  if (result.code !== 0)
    throw new Error(result.stderr || `gh exited with code ${result.code}`);
  return result.stdout ? JSON.parse(result.stdout) : {};
}

export async function upsertComment({
  repository,
  pr,
  failed,
  run,
  request = api,
}) {
  const comments = await request(
    `/repos/${repository}/issues/${pr}/comments?per_page=100`
  );
  const existing = comments.find(c => String(c.body ?? '').startsWith(MARKER));
  if (!failed && !existing) return 'none';
  const body = failed ? failureBody(run) : resolvedBody(run);
  if (existing) {
    await request(`/repos/${repository}/issues/comments/${existing.id}`, {
      method: 'PATCH',
      body: { body },
    });
    return 'updated';
  }
  await request(`/repos/${repository}/issues/${pr}/comments`, {
    method: 'POST',
    body: { body },
  });
  return 'posted';
}

async function main(mode) {
  const run = {
    repository: process.env.GITHUB_REPOSITORY,
    runId: process.env.RUN_ID,
    attempt: process.env.RUN_ATTEMPT || '1',
  };
  if (mode === 'summary') {
    const { appendFileSync } = await import('node:fs');
    console.log(
      `::error title=Homepage snapshot not carried::This PR changes the homepage picture. If intended, run ${adoptCommand(run.runId, run.attempt)} and commit the new baseline.`
    );
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${failureBody(run)}\n`);
    return 0;
  }
  if (mode === 'comment') {
    const failed = process.env.COMPARE_RESULT === 'failure';
    try {
      const outcome = await upsertComment({
        repository: run.repository,
        pr: process.env.PR_NUMBER,
        failed,
        run,
      });
      console.log(`visual-baseline-carry: comment ${outcome}`);
    } catch (error) {
      console.log(
        `::warning title=Homepage snapshot notice::could not update the PR comment (${error.message}); the job summary still names the adopt command.`
      );
    }
    return 0;
  }
  console.error('usage: visual-baseline-carry.mjs summary|comment');
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`)
  process.exitCode = await main(process.argv[2]);
