import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { test } from 'node:test';

const { load } = createRequire(import.meta.url)('js-yaml');
const file = resolve(
  import.meta.dirname,
  '../../../.github/workflows/fleet-rules-evidence.yml'
);
const workflow = load(readFileSync(file, 'utf8'));
// #D2 (2026-12-08): recovery is the hop's job, not a second evidence run per
// Source Validation run. The evidence workflow keeps only its PR-event run.
const hop = load(
  readFileSync(
    resolve(
      import.meta.dirname,
      '../../../.github/workflows/fleet-rules-ready-rerun.yml'
    ),
    'utf8'
  )
);
const recovery = hop.jobs.recover;

// Evaluate the group expression the way Actions would, for two events.
function group(prNumber, headSha) {
  const expr = String(workflow.concurrency.group)
    .replace(/^\$\{\{\s*|\s*\}\}$/g, '')
    .replace(
      /github\.event_name == 'workflow_run' && format\([^)]*\) \|\| /,
      ''
    );
  const format = (fmt, ...args) => fmt.replace(/\{(\d)\}/g, (_, i) => args[i]);
  return new Function(
    'format',
    'github',
    `return ${expr.replace(/github\.event\.pull_request\.number/g, 'github.pr').replace(/github\.event\.pull_request\.head\.sha/g, 'github.sha')};`
  )(format, { pr: prNumber, sha: headSha });
}

test('evidence runs for different heads of one PR never share a concurrency group', () => {
  assert.notEqual(group(23270, '2202898'), group(23270, 'efbef0d'));
  assert.equal(group(23270, 'efbef0d'), group(23270, 'efbef0d'));
  assert.match(String(workflow.concurrency.group), /pull_request\.head\.sha/);
});

test('the evidence workflow never triggers on Source Validation completion', () => {
  assert.equal(workflow.on.workflow_run, undefined);
  assert.equal(workflow.jobs.rerun, undefined);
  assert.deepEqual(hop.on.workflow_run.workflows, [
    'Fleet Rules Evidence',
    'Source Validation',
  ]);
});

test('the recovery job re-runs a cancelled evidence run for the head, capped by attempt', () => {
  const run = recovery.steps.map(s => s.run ?? '').join('\n');
  assert.match(run, /"\$concl" = cancelled/);
  assert.match(run, /rerun_evidence rerun "cancelled fleet evidence run"/);
  assert.match(run, /"\$attempt" -lt 3/);
  assert.match(run, /sort_by\(\[\.created_at, \.id\]\)/);
});

const rerunStep = recovery.steps.find(step =>
  step.name?.startsWith('Re-run PR Ready')
).run;

function runEvidenceRerun(conclusion, postExit) {
  return spawnSync(
    'bash',
    [
      '-c',
      `node() {
        if [[ " $* " == *" -X POST "* ]]; then
          echo "POST $*" >&2
          if [ "$POST_EXIT" = 75 ]; then
            echo 'github-quota-deferred: primary until 2099-01-01T00:00:00Z' >&2
          elif [ "$POST_EXIT" != 0 ]; then
            echo 'HTTP 403' >&2
          fi
          return "$POST_EXIT"
        fi
        printf '123\t%s\t1\n' "$CONCLUSION"
      }
      ${rerunStep}`,
    ],
    {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GH_READ_TOKEN: 'app-read',
        GH_TOKEN: 'workflow-write',
        HEAD_SHA: 'a'.repeat(40),
        REPOSITORY: 'JovieInc/Jovie',
        RUN_ID: '456',
        CONCLUSION: conclusion,
        POST_EXIT: String(postExit),
      },
    }
  );
}

test('quota deferral past the rerun budget ends recovery without a verdict', () => {
  for (const [conclusion, endpoint] of [
    ['failure', 'rerun-failed-jobs'],
    ['cancelled', 'rerun'],
  ]) {
    const result = runEvidenceRerun(conclusion, 75);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, new RegExp(`/runs/123/${endpoint}\\n`));
    assert.match(result.stdout, /made no decision and re-ran nothing/);
    assert.doesNotMatch(result.stdout, /^Re-ran/m);
  }
});

test('evidence rerun still reports a successful POST and fails on a forbidden POST', () => {
  const success = runEvidenceRerun('failure', 0);
  assert.equal(success.status, 0, success.stderr);
  assert.match(success.stdout, /Re-ran fleet evidence run 123/);

  const forbidden = runEvidenceRerun('failure', 1);
  assert.equal(forbidden.status, 1);
  assert.match(forbidden.stderr, /HTTP 403/);
  assert.doesNotMatch(forbidden.stdout, /made no decision|^Re-ran/m);
});
