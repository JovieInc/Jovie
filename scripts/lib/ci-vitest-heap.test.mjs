import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { load } from 'js-yaml';
import { vitestBudget } from './ci-vitest-heap.mjs';

test('forks fit CPU and memory with coordinator and native headroom', () => {
  assert.deepEqual(vitestBudget(2, 16384), { workers: 2, heap: 2048 });
  assert.deepEqual(vitestBudget(32, 16384), { workers: 4, heap: 2048 });
  assert.deepEqual(vitestBudget(8, 8192), { workers: 2, heap: 2048 });
  assert.deepEqual(vitestBudget(8, 3072), { workers: 1, heap: 1536 });
  assert.throws(() => vitestBudget(8, 2048), /Insufficient/);
  assert.throws(() => vitestBudget(0, 8192), /Invalid/);
});

function checkBudget(run) {
  assert.match(
    run,
    /^budget=\$\(node scripts\/lib\/ci-vitest-heap\.mjs "\$\(nproc\)"\)\s+read -r workers heap <<< "\$budget"\s+export NODE_OPTIONS="--max-old-space-size=\$heap"/m
  );
  assert.equal(run.match(/--max-old-space-size/g)?.length, 1);
  assert.equal(run.match(/--maxWorkers/g)?.length, 1);
  assert.doesNotMatch(run, /--pool\b/);
  assert.match(run, /"?--maxWorkers="?[$]workers" --fileParallelism/);
}

test('JOV-INV-049: both web unit lanes consume the fork budget', () => {
  for (const [file, job, step] of [
    ['ci', 'ci-unit-tests', 'Run unit tests'],
    [
      'source-validation',
      'unit',
      'Run web unit tests related to the exact PR diff',
    ],
  ]) {
    const workflow =
      /** @type {{jobs: Record<string, {steps: {name:string,run:string}[]}>}} */ (
        load(readFileSync(`.github/workflows/${file}.yml`, 'utf8'))
      );
    const run = workflow.jobs[job].steps.find(s => s.name === step)?.run;
    assert.ok(run);
    checkBudget(run);
    assert.throws(() => checkBudget(run + ' --pool=forks'));
    assert.throws(() => checkBudget(run.replace('$workers', '$(nproc)')));
    assert.throws(() => checkBudget(run.replace('$heap', '3072')));
  }
});

test('profiled suites do not reintroduce per-case graph resets', () => {
  for (const [file, limit] of Object.entries({
    'api/chat/onboarding-handler': 0,
    'auth/waitlist-gating': 5,
    'app/public-surface-guardrails': 4,
  })) {
    const source = readFileSync(`apps/web/tests/unit/${file}.test.ts`, 'utf8');
    assert.ok(
      (source.match(/vi\.resetModules\(/g)?.length ?? 0) <= limit,
      file
    );
    assert.doesNotMatch(source, /beforeEach\([^{}]*\{\s*vi\.resetModules\(/);
  }
});
