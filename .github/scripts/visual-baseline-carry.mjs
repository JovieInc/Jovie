#!/usr/bin/env node
// api-budget: github-actions-token 20/hr - one comment list plus one post or edit per homepage-snapshot PR run, no retries beyond runGh policy.
// Reports the homepage picture check (apps/web/tests/e2e/picture-check.spec.ts)
// on the pull request. The check renders main and the change side by side, so
// there is no saved picture to refresh.
// classify: names the result for green enrollment (JOV-18042).
// summary: job summary + error annotation.
// comment: one sticky PR comment, posted on failure and marked resolved on pass.
const MARKER = '<!-- visual-baseline-carry -->';

export function failureBody({ repository, runId, attempt }) {
  return [
    MARKER,
    '### Homepage picture check',
    '',
    'This change was rendered next to main. The run names what failed, and its artifact holds both pictures for every screen size.',
    '',
    '- **`PICTURE-BROKEN`**: the change breaks something main does not, such as a missing button, a picture that does not load or a page wider than the screen. Fix the page.',
    '- **`PICTURE-NEEDS-OK`**: nothing is broken, but the first screen looks clearly new and no approval travels with the change.',
    '',
    'For a new design, get it approved from screenshots and record that in `docs/design-system/approvals/homepage-visual-approval.json`. `node scripts/homepage-baseline-approval.mjs digest` prints the `sourcesDigest` for your committed homepage, and `verify` checks the receipt. Commit and push it, and the check passes. No picture has to be refreshed.',
    '',
    `Run: https://github.com/${repository}/actions/runs/${runId}/attempts/${attempt}`,
  ].join('\n');
}

export function resolvedBody({ repository, runId, attempt }) {
  return [
    MARKER,
    '### Homepage picture check passes',
    '',
    `Nothing on the homepage is broken, and any new design is approved, as of https://github.com/${repository}/actions/runs/${runId}/attempts/${attempt}.`,
  ].join('\n');
}

// JOV-18042: green enrollment holds a head only on this title, so a capture
// that failed for another reason never holds a pull request.
export const PICTURE_DIFFERS_TITLE = 'Homepage picture differs';
const VERDICT = /PICTURE-(BROKEN|NEEDS-OK) [^\r\n]*/u;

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
  const verdicts = failed.flatMap(({ result }) =>
    (result.errors ?? []).flatMap(error => {
      const verdict = VERDICT.exec(String(error?.message ?? ''));
      return verdict ? [verdict[0]] : [];
    })
  );
  if (verdicts.length > 0)
    return { kind: 'picture-differs', tests: [...new Set(verdicts)] };
  return { kind: 'capture-error', tests: failed.map(f => f.title) };
}

export function classifyAnnotation({ kind, tests }) {
  const names = tests
    .slice(0, 5)
    .join(' | ')
    .replace(/[\r\n%]/gu, ' ');
  if (kind === 'picture-differs')
    return `::error title=${PICTURE_DIFFERS_TITLE}::${names}. The merge queue holds this head until a new push or a green rerun.`;
  if (kind === 'capture-error')
    return `::warning title=Homepage capture error::${names} failed without a verdict on the page; the merge queue still admits this head.`;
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
      '::error title=Homepage picture check::This change breaks the homepage or carries a new design with no approval. The job summary says which, and what to do.'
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
        `visual-baseline-carry: comment unchanged (${process.env.COMPARE_KIND || 'unknown'} is not a verdict on the page)`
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
