import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildSteps,
  certified,
  exitCode,
  wentLive,
} from './captain-checks.mjs';

const step = (name, minutes, conclusion = 'success') => ({
  name,
  conclusion,
  started_at: '2026-12-24T14:00:00Z',
  completed_at: new Date(
    Date.parse('2026-12-24T14:00:00Z') + minutes * 60_000
  ).toISOString(),
});

test('counts each long build, whatever it is called, and nothing else', () => {
  const jobs = [
    { steps: [step('Build (preview target for staging verification)', 4)] },
    {
      steps: [
        step('Build and stage production deployment', 7),
        step('Rebuild the site', 6),
        step('Prove canonical navigation budgets on exact staged build', 4),
        step('Restore production Next build cache', 3),
        step('Build exact-deployment Lighthouse config', 0),
        step('Build and stage production deployment', 7, 'failure'),
      ],
    },
    {},
  ];
  assert.equal(buildSteps(jobs).length, 3);
});

test('a skipped or cancelled certification is no verdict', () => {
  const run = conclusion =>
    certified([
      { name: 'Golden Path Certification (Landed Production)', conclusion },
    ]);
  assert.equal(run('success'), true);
  assert.equal(run('failure'), false);
  assert.equal(run('skipped'), null);
  assert.equal(run('cancelled'), null);
  assert.equal(certified([]), null);
});

test('only a release that reached production counts', () => {
  const live = conclusion =>
    wentLive([
      { name: 'Production Release / Promote to Production', conclusion },
    ]);
  assert.equal(live('success'), true);
  assert.equal(live('skipped'), false);
});

test('too few results is "can\'t tell", never a pass', () => {
  assert.equal(exitCode([true, true]), 2);
  assert.equal(exitCode([true, true, true]), 0);
  assert.equal(exitCode([true, false, true]), 1);
});
