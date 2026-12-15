import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { load } from 'js-yaml';

// TIM-248: PR Ready exited 75 on a head's first attempt whenever the fleet rule
// evidence lookup was deferred -- a quota shed, or the evidence run still in
// flight -- and the head only went green when the Fleet Rules Ready Re-run hop
// fired after the verdict landed. The step now holds for the verdict inside the
// job, bounded by EVIDENCE_WAIT_SECONDS. These cases drive the shipped step text
// against a stubbed api-client CLI, so the contract under test is the workflow's
// own shell rather than a copy of it.

const root = resolve(import.meta.dirname, '../../..');
const workflow = /** @type {any} */ (
  load(
    readFileSync(join(root, '.github/workflows/source-validation.yml'), 'utf8')
  )
);
const STEP = 'Require fleet-rule evidence';
const HEAD = 'b'.repeat(40);
const HEAD_REF = 'glm/tim-248-deferral-wait';

/** Stub standing in for `node packages/api-client/cli.ts`: scripted per read. */
const STUB = `#!/usr/bin/env bash
set -u
state="$STUB_DIR"
target="\${!#}"
if [[ "$target" == *"/pulls/"* ]]; then
  printf '[{"sha":"%s"}]\\n' "$STUB_HEAD"
  exit 0
fi
count=$(cat "$state/runs-count" 2>/dev/null || echo 0)
count=$((count + 1))
printf '%s' "$count" > "$state/runs-count"
[ -f "$state/run-$count.body" ] && cat "$state/run-$count.body"
code=0
[ -f "$state/run-$count.code" ] && code=$(cat "$state/run-$count.code")
exit "$code"
`;

function stepRun() {
  const step = workflow.jobs.ready.steps.find(item => item.name === STEP);
  assert.ok(step?.run, `${STEP} step`);
  return step.run;
}

/** @param {{ status?: string, conclusion?: string | null, title?: string, created?: string, headSha?: string }} [input] */
function evidenceRun({
  status = 'completed',
  conclusion = 'success',
  title = 'fleet-rules #28883 base=main',
  created = '2026-12-10T15:00:30Z',
  headSha = HEAD,
} = {}) {
  return JSON.stringify({
    total_count: 1,
    workflow_runs: [
      {
        id: 1,
        path: '.github/workflows/fleet-rules-evidence.yml',
        display_title: title,
        head_branch: HEAD_REF,
        head_repository: { id: 42 },
        head_sha: headSha,
        status,
        conclusion,
        created_at: created,
        html_url: 'https://github.com/JovieInc/Jovie/actions/runs/1',
      },
    ],
  });
}

const PASSING = evidenceRun();
const IN_FLIGHT = evidenceRun({ status: 'in_progress', conclusion: null });
const FAILING = evidenceRun({ conclusion: 'failure' });

/**
 * One read of the run list: `code` is the api-client exit code (75 = deferred).
 * @param {{ code?: number, body?: string } | string} response
 */
const read = response =>
  typeof response === 'string' ? { code: 0, body: response } : response;

/**
 * Run the shipped step with the api-client stubbed.
 * @param {{ reads: Array<{ code?: number, body?: string } | string>, wait?: string, poll?: string }} input
 */
function runStep({ reads, wait = '1', poll = '1' }) {
  const dir = mkdtempSync(join(tmpdir(), 'pr-ready-evidence-wait-'));
  try {
    mkdirSync(join(dir, 'work', '.github/workflows'), { recursive: true });
    writeFileSync(
      join(dir, 'work', '.github/workflows/fleet-rules-evidence.yml'),
      'trusted\n'
    );
    mkdirSync(join(dir, 'state'), { recursive: true });
    mkdirSync(join(dir, 'bin'), { recursive: true });
    writeFileSync(join(dir, 'bin/node'), STUB);
    chmodSync(join(dir, 'bin/node'), 0o755);
    reads.map(read).forEach((response, index) => {
      writeFileSync(
        join(dir, 'state', `run-${index + 1}.body`),
        response.body ?? ''
      );
      writeFileSync(
        join(dir, 'state', `run-${index + 1}.code`),
        String(response.code ?? 0)
      );
    });
    writeFileSync(join(dir, 'step.sh'), stepRun());
    const result = spawnSync('bash', [join(dir, 'step.sh')], {
      cwd: join(dir, 'work'),
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
        STUB_DIR: join(dir, 'state'),
        STUB_HEAD: HEAD,
        GH_TOKEN: 'unused',
        PR_NUMBER: '28883',
        HEAD_REF,
        HEAD_REPO_ID: '42',
        REPOSITORY: 'JovieInc/Jovie',
        HEAD_SHA: HEAD,
        EVENT_UPDATED_AT: '2026-12-10T15:00:00Z',
        EVIDENCE_WAIT_SECONDS: wait,
        EVIDENCE_POLL_SECONDS: poll,
      },
    });
    const counter = join(dir, 'state', 'runs-count');
    return {
      status: result.status,
      output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
      reads: existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a completed passing verdict passes on the first read', () => {
  const step = runStep({ reads: [PASSING] });
  assert.equal(step.status, 0, step.output);
  assert.match(step.output, /Fleet rules passed: https:\/\/github\.com\//);
  assert.equal(step.reads, 1, 'the verdict must not be read twice');
});

test('a quota deferral is waited out instead of failing the first attempt', () => {
  const step = runStep({ reads: [{ code: 75 }, PASSING] });
  assert.equal(step.status, 0, step.output);
  assert.match(
    step.output,
    /::notice::Fleet rule evidence lookup was github-quota-deferred; not a verdict on this PR\./
  );
  assert.match(step.output, /Fleet rules passed: /);
  assert.equal(step.reads, 2);
});

test('evidence still in flight is waited out, not reported missing', () => {
  const step = runStep({ reads: [IN_FLIGHT, PASSING] });
  assert.equal(step.status, 0, step.output);
  assert.match(
    step.output,
    /::notice::Fleet rule evidence is in_progress \(github-quota-deferred or not yet complete\); not a verdict on this PR\./
  );
  assert.doesNotMatch(step.output, /::error::/);
  assert.equal(step.reads, 2);
});

test('a real failure after a deferral still fails the check', () => {
  const step = runStep({ reads: [{ code: 75 }, FAILING] });
  assert.equal(step.status, 1, step.output);
  assert.match(
    step.output,
    /::error::Fleet rules did not pass or were deferred \(read the Fleet Rules Evidence run: /
  );
});

test('an expired window fails closed as a deferral, never as a pass', () => {
  const step = runStep({
    reads: [IN_FLIGHT, IN_FLIGHT, IN_FLIGHT],
    wait: '2',
    poll: '1',
  });
  assert.equal(step.status, 75, step.output);
  assert.equal(
    step.reads,
    3,
    'EVIDENCE_WAIT_SECONDS / EVIDENCE_POLL_SECONDS + 1'
  );
  assert.match(
    step.output,
    /::error::Fleet rule evidence is in_progress \(github-quota-deferred or not yet complete\) after 3 read\(s\) over 2s; not a verdict on this PR\./
  );
  assert.doesNotMatch(step.output, /Fleet rules passed/);
});

test('an expired quota window keeps the deferral the red classifier reads', () => {
  const step = runStep({ reads: [{ code: 75 }], wait: '0' });
  assert.equal(step.status, 75, step.output);
  assert.equal(step.reads, 1);
  assert.match(
    step.output,
    /::error::Fleet rule evidence lookup was github-quota-deferred after 1 read\(s\)/
  );
});

test('a raised look-up error is waited out and then fails closed', () => {
  const step = runStep({
    reads: [{ code: 4 }, { code: 4 }],
    wait: '1',
    poll: '1',
  });
  assert.equal(step.status, 75, step.output);
  assert.match(
    step.output,
    /::error::Fleet rule evidence lookup failed \(client exit 4\) after 2 read\(s\)/
  );
});
