#!/usr/bin/env node
// api-budget: github-actions-token 20/hr - one comment list plus one post or edit per homepage-snapshot PR run, no retries beyond runGh policy.
// JOV-17939: a PR that changes a snapshotted page must carry its new picture.
// The homepage has approved Pen stills, so visual-baseline-adopt.mjs refuses it;
// its picture changes only through visual-regression.yml's approved refresh.
// summary: job summary + error annotation naming that route.
// comment: one sticky PR comment, posted on failure and marked resolved on pass.
const MARKER = '<!-- visual-baseline-carry -->';

export const REFRESH_COMMAND =
  'gh workflow run visual-regression.yml --ref "$(git branch --show-current)" -f approved_homepage_baselines=true';

export function failureBody({ repository, runId, attempt }) {
  return [
    MARKER,
    '### Homepage snapshot does not match the committed picture',
    '',
    'This PR changes a snapshotted homepage surface, and its render differs from the committed baseline. The merge queue compares against the same baseline, so green enrollment holds this head until a new push, a green rerun of this job, or new homepage baselines on main.',
    '',
    'If the change is intended:',
    '',
    "1. Get Tim's approval of the new homepage from screenshots.",
    '2. Record it in `docs/design-system/approvals/homepage-visual-approval.json`. `node scripts/homepage-baseline-approval.mjs digest` prints the `sourcesDigest` for your committed homepage, and `verify` checks the receipt. Commit and push it.',
    '3. From your branch, run the approved refresh. It renders the homepage and commits the new picture to this branch:',
    '',
    '```sh',
    REFRESH_COMMAND,
    '```',
    '',
    'If that workflow is switched off, the refresh cannot run; ask its owner rather than turning it on. `scripts/visual-baseline-adopt.mjs` refuses homepage pictures on purpose.',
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

// JOV-18042: the merge queue refuses a head only on a real picture
// difference, so the job names which kind of red it is.
export const PICTURE_DIFFERS_TITLE = 'Homepage picture differs';
const PICTURE_ERRORS = [
  /pixels \(ratio [0-9.]+ of all image pixels\) are different/u,
  /Expected an image \d+px by \d+px, received \d+px by \d+px/u,
  /A snapshot doesn't exist at /u,
];
const CAPTURE_ERRORS = [
  /Failed to take two consecutive stable screenshots/u,
  /Unable to capture screenshot/u,
];

function failedTests(suites, out = []) {
  for (const suite of suites ?? []) {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const last = (t.results ?? []).at(-1);
        if (t.status === 'unexpected' && last)
          out.push({ title: spec.title, result: last });
      }
    }
    failedTests(suite.suites, out);
  }
  return out;
}

export function classifyReport(report, outcome) {
  if (outcome === 'success') return { kind: 'match', tests: [] };
  if (!report || !Array.isArray(report.suites))
    return { kind: 'unreadable', tests: [] };
  const failed = failedTests(report.suites);
  if (failed.length === 0) return { kind: 'unreadable', tests: [] };
  const differs = failed.filter(({ result }) => {
    const messages = (result.errors ?? []).map(e => String(e?.message ?? ''));
    if (messages.some(m => CAPTURE_ERRORS.some(re => re.test(m)))) return false;
    return messages.some(m => PICTURE_ERRORS.some(re => re.test(m)));
  });
  if (differs.length > 0)
    return { kind: 'picture-differs', tests: differs.map(f => f.title) };
  return { kind: 'capture-error', tests: failed.map(f => f.title) };
}

export function classifyAnnotation({ kind, tests }) {
  const names = tests
    .slice(0, 5)
    .join(', ')
    .replace(/[\r\n%]/gu, ' ');
  if (kind === 'picture-differs')
    return `::error title=${PICTURE_DIFFERS_TITLE}::${names} differ from the committed baseline. The merge queue holds this head until a new push, a green rerun, or new homepage baselines on main.`;
  if (kind === 'capture-error')
    return `::warning title=Homepage capture error::${names} failed without a picture difference; the merge queue still admits this head.`;
  if (kind === 'unreadable')
    return '::warning title=Homepage result unreadable::No readable Playwright result; the merge queue still admits this head.';
  return null;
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
      `::error title=Homepage snapshot not carried::This PR changes the homepage picture. If intended, it needs Tim's approval receipt and the approved_homepage_baselines refresh in visual-regression.yml; the job summary has the steps.`
    );
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${failureBody(run)}\n`);
    return 0;
  }
  if (mode === 'classify') {
    const { appendFileSync, readFileSync } = await import('node:fs');
    let report = null;
    try {
      report = JSON.parse(readFileSync(process.env.REPORT_PATH, 'utf8'));
    } catch {
      report = null;
    }
    const verdict = classifyReport(report, process.env.COMPARE_OUTCOME);
    const annotation = classifyAnnotation(verdict);
    if (annotation) console.log(annotation);
    console.log(`visual-baseline-carry: kind=${verdict.kind}`);
    if (process.env.GITHUB_OUTPUT)
      appendFileSync(process.env.GITHUB_OUTPUT, `kind=${verdict.kind}\n`);
    return 0;
  }
  if (mode === 'comment') {
    if (
      process.env.COMPARE_RESULT === 'failure' &&
      process.env.COMPARE_KIND !== 'picture-differs'
    ) {
      console.log(
        `visual-baseline-carry: comment unchanged (${process.env.COMPARE_KIND || 'unknown'} is not a picture difference)`
      );
      return 0;
    }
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
        `::warning title=Homepage snapshot notice::could not update the PR comment (${error.message}); the job summary still has the steps.`
      );
    }
    return 0;
  }
  console.error('usage: visual-baseline-carry.mjs summary|comment|classify');
  return 2;
}

if (import.meta.url === `file://${process.argv[1]}`)
  process.exitCode = await main(process.argv[2]);
