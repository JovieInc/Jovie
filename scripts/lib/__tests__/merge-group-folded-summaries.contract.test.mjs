import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { blockingJobs } from '../merge-group-evidence-read.mjs';
import {
  expandFoldedSummaries,
  FOLDED_SUMMARIES,
  summaryLog,
} from '../merge-group-folded-summaries.mjs';

const { jobs } = /** @type {{ jobs: Record<string, any> }} */ (
  load(
    readFileSync(
      resolve(import.meta.dirname, '../../../.github/workflows/ci.yml'),
      'utf8'
    )
  )
);
const READY = 'ci-merge-group-ready';
const FAST_LEAVES = [
  'ci-fast-typecheck',
  'ci-fast-remaining-shards',
  'ci-profile-admission-browser',
  'ci-profile-viewport-sweep',
  'ci-fast-structural-python',
  'ci-fast-structural-web',
  'ci-fast-structural-lanes-shards',
];
const SUMMARY_STEPS = [
  'Combine lanes coverage and enforce all module floors',
  'Require every ci-fast lane group to pass',
  'Join exact lane results',
  'Evaluate combined-head checks',
];

/** True when an admitted, all-green merge group starts this job. */
function runsInMergeGroup(id) {
  const condition = String(jobs[id].if ?? 'true')
    .trim()
    .replace(/^\$\{\{|\}\}$/g, '')
    .replace(/[\w.]+\.\*\.\w+/g, '[]')
    .replace(/\b(needs)\.([\w-]+)/g, '$1["$2"]');
  const outputs = new Proxy(
    {},
    { get: (_t, name) => (name === 'blog_content_only' ? 'false' : 'true') }
  );
  return Boolean(
    runInNewContext(condition, {
      always: () => true,
      cancelled: () => false,
      success: () => true,
      failure: () => false,
      contains: (all, item) => all.includes(item),
      github: { event_name: 'merge_group', ref: 'refs/heads/queue' },
      vars: {},
      needs: new Proxy({}, { get: () => ({ result: 'success', outputs }) }),
    })
  );
}

const needsOf = id => [jobs[id].needs ?? []].flat();

/** Runner waits one after another from the end of `leaf` to PR Ready. */
function waitsAfter(leaf, id = READY) {
  const chains = needsOf(id)
    .filter(need => need !== leaf && runsInMergeGroup(need))
    .map(need => waitsAfter(leaf, need))
    .filter(Boolean);
  const direct = needsOf(id).includes(leaf) ? 1 : 0;
  return Math.max(direct, ...chains.map(chain => chain + 1));
}

describe('merge-group summaries share one runner (JOV-18258)', () => {
  it.each(FAST_LEAVES)('waits for one runner after %s', leaf => {
    expect(runsInMergeGroup(leaf)).toBe(true);
    expect(waitsAfter(leaf)).toBe(1);
  });

  it('runs each summary step in PR Ready and in no other merge-group job', () => {
    for (const name of SUMMARY_STEPS) {
      const owners = Object.keys(jobs).filter(
        id =>
          runsInMergeGroup(id) &&
          jobs[id].steps?.some(step => step.name === name)
      );
      expect(owners, name).toEqual([READY]);
    }
    for (const [id, job] of Object.entries(jobs))
      if (FOLDED_SUMMARIES.includes(job.name))
        expect(runsInMergeGroup(id), id).toBe(false);
  });

  it('runs the same summary commands as the separate jobs', () => {
    for (const id of [
      'ci-fast-structural-lanes',
      'ci-fast',
      'ci-product-lane-receipt',
    ])
      for (const step of jobs[id].steps.filter(item => item.name)) {
        const folded = jobs[READY].steps.find(item => item.name === step.name);
        expect(folded?.run, step.name).toBe(step.run);
        expect(folded?.uses, step.name).toBe(step.uses);
        expect(folded?.with, step.name).toEqual(step.with);
        expect(folded?.['continue-on-error'], step.name).toBeUndefined();
      }
  });
});

const names = jobs[READY].steps.map(step => step.name ?? `Run ${step.uses}`);
/** A PR Ready job as GitHub lists it, with the given steps red. */
const readyJob = (...red) => ({
  id: 7,
  name: 'PR Ready',
  conclusion: red.length ? 'failure' : 'success',
  steps: ['Set up job', ...names, 'Complete job'].map(name => ({
    name,
    conclusion: red.includes(name) ? 'failure' : 'success',
  })),
});
const [FLOORS, FAST, RECEIPT, EVALUATE] = SUMMARY_STEPS;

describe('readers still see one record per summary', () => {
  it('names the summary and step that failed', () => {
    const split = expandFoldedSummaries([
      readyJob(FLOORS, FAST, RECEIPT, EVALUATE),
    ]);
    expect(
      split.map(job => [
        job.name,
        job.steps
          .filter(step => step.conclusion === 'failure')
          .map(step => step.name),
      ])
    ).toEqual([
      ['ci-fast (structural lanes)', [FLOORS]],
      ['ci-fast', [FAST]],
      ['Product Lane Receipt', [RECEIPT]],
      ['PR Ready', [EVALUATE]],
    ]);
    expect(split.map(job => job.conclusion)).toEqual(Array(4).fill('failure'));
  });

  it('keeps a runner setup failure with PR Ready', () => {
    const split = expandFoldedSummaries([readyJob('Set up job')]);
    expect(
      split.filter(job => job.conclusion === 'failure').map(job => job.name)
    ).toEqual(['PR Ready']);
    expect(split.at(-1).steps[0]).toMatchObject({ conclusion: 'failure' });
  });

  it('leaves jobs from before the fold unchanged', () => {
    const before = [
      { name: 'ci-fast', conclusion: 'failure', steps: [{ name: FAST }] },
      { name: 'PR Ready', conclusion: 'failure', steps: [{ name: EVALUATE }] },
    ];
    expect(expandFoldedSummaries(before)).toBe(before);
  });

  it('blames the coverage floors, not PR Ready', () => {
    const result = blockingJobs(
      [readyJob(FLOORS, FAST, RECEIPT, EVALUATE)],
      () => ''
    );
    expect(result.causes.map(job => job.name)).toEqual([
      'ci-fast (structural lanes)',
    ]);
  });

  it('blames the failed test job when every summary only repeats it', () => {
    const typecheck = {
      id: 1,
      name: 'ci-fast (typecheck)',
      conclusion: 'failure',
      steps: [{ name: 'Run typecheck', conclusion: 'failure' }],
    };
    const result = blockingJobs(
      [typecheck, readyJob(FAST, RECEIPT, EVALUATE)],
      () => ''
    );
    expect(result.causes).toEqual([typecheck]);
  });

  it('reads only the lines of its own summary from the shared log', () => {
    const [lanes] = expandFoldedSummaries([readyJob(FLOORS, FAST, EVALUATE)]);
    const line = (step, text) => `PR Ready\t${step}\t${text}`;
    const log = [
      line(FLOORS, 'floor'),
      line(FAST, 'aggregate'),
      line('UNKNOWN STEP', 'kept'),
    ].join('\n');
    expect(summaryLog(lanes, log).split('\n')).toEqual([
      line(FLOORS, 'floor'),
      line('UNKNOWN STEP', 'kept'),
    ]);
  });
});
