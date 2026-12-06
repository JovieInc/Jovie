import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  filterList,
  triggerNames,
  workflowTriggers,
} from '../workflow-triggers.mjs';

// Measured 2026-10-25 over 85 PR heads from the last 3h: Source Validation was
// the last of {Source Validation, Fork PR Gate, PR Size Guard} to complete on
// 84 of them. Every extra workflow_run subscription is another wake per head
// for the listener workflows, so subscribe only to what can be the last signal.
const read = name =>
  readFileSync(
    new URL(`../../../.github/workflows/${name}`, import.meta.url),
    'utf8'
  );

const subscribed = text => {
  const block = text.match(/\n {2}workflow_run:\n {4}workflows: \[(.*?)\]/);
  assert.ok(block, 'workflow_run subscription list exists');
  return block[1].split(',').map(x => x.trim().replace(/^'|'$/g, ''));
};

test('Auto-Ready Agent Drafts keeps Source Validation as its only completion wake', () => {
  const workflow = read('auto-ready-agent-drafts.yml');
  const on = workflowTriggers(workflow);
  assert.deepEqual(triggerNames(on), [
    'repository_dispatch',
    'workflow_dispatch',
    'workflow_run',
  ]);
  assert.deepEqual(subscribed(workflow), ['Source Validation']);
  assert.deepEqual(filterList(on.workflow_run.types), ['completed']);
  assert.deepEqual(filterList(on.repository_dispatch.types), [
    'clock_auto_ready_green_drafts',
  ]);
  assert.doesNotMatch(workflow, /^concurrency:|github\.event\.check_suite/m);
  assert.ok(
    workflow.includes(
      "github.event_name == 'workflow_dispatch' && inputs.pr_number == ''"
    )
  );

  const greenSource = workflow.slice(workflow.indexOf('\n  green-source:'));
  for (const fragment of [
    'group: auto-ready-green-source-${{ github.event.inputs.pr_number',
    "cancel-in-progress: ${{ github.event_name != 'repository_dispatch' }}",
    "MISSED_COHORT: ${{ github.event_name == 'repository_dispatch' && 'all' || '0' }}",
    "github.event.workflow_run.event == 'pull_request'",
    'actions/create-github-app-token@64ab729a6294000f5aa4a4bc0b73d1f32bc45510',
    'GH_TOKEN: ${{ steps.app-token.outputs.token }}',
    'TARGET_PR',
    'TARGET_HEAD',
    'run: bash scripts/auto-ready-green-drafts.sh',
  ]) {
    assert.ok(greenSource.includes(fragment), fragment);
  }
  assert.ok(
    greenSource.indexOf('Debounce repeated source completions') <
      greenSource.indexOf('actions/create-github-app-token@')
  );
  assert.doesNotMatch(
    greenSource,
    /ready_for_review\/CI cascade|secrets\.GITHUB_TOKEN/
  );
});

test('Merge Queue Green Enroll does not wake on Fork PR Gate completions', () => {
  const list = subscribed(read('merge-queue-green-enroll.yml'));
  assert.ok(!list.includes('Fork PR Gate'));
  // PR Size Guard also publishes the merge-group contexts the failure hold reads.
  for (const name of ['Source Validation', 'CI', 'PR Size Guard'])
    assert.ok(list.includes(name), `${name} stays subscribed`);
});

test('Merge Queue Green Enroll does not wake on pull_request_target synchronize', () => {
  const text = read('merge-queue-green-enroll.yml');
  const types = text.match(
    /\n {2}pull_request_target:\n(?: {4}#.*\n)* {4}types: \[(.*?)\]/
  );
  assert.ok(types, 'pull_request_target types exist');
  assert.ok(!types[1].includes('synchronize'));
  for (const kept of [
    'ready_for_review',
    'unlabeled',
    'reopened',
    'converted_to_draft',
  ])
    assert.ok(types[1].includes(kept), `${kept} stays`);
});

// 2026-11-19 bookkeeping-noop audit: the fixtures below enumerate every
// trigger case that leads to real work in these listener workflows, so an
// `on:`-level filter can never be tightened past a live path unnoticed.

test('Merge Queue Green Enroll ignores main-branch workflow_run completions', () => {
  const text = read('merge-queue-green-enroll.yml');
  // Staged landing (2026-11-19 bookkeeping-noop audit): agent tokens cannot
  // write .github/workflows, so the branches-ignore filter ships as a staged
  // diff for a workflows-capable writer (Tim / the Mac gh lane). While the
  // filter is absent this test stays dormant — CI on main pushes is the only
  // main-branch completion class of the three subscribed workflows, and it
  // can never reach a real-work job here. Once the filter lands it must keep
  // ignoring main; deleting the filter while the audit marker stays re-reddens.
  const block = text.match(
    /\n {2}workflow_run:\n {4}workflows: \[(.*?)\]\n {4}types: \[(.*?)\]\n(?: {4}#.*\n)* {4}branches-ignore: \[(.*?)\]/
  );
  if (block) {
    assert.ok(
      block[3].split(',').some(x => x.trim().replace(/^'|'$/g, '') === 'main'),
      'main is ignored'
    );
  } else {
    assert.ok(
      !text.includes('~38/day, 2026-11-19 audit'),
      'branches-ignore was removed but the 2026-11-19 audit marker stays: restore the main-branch filter'
    );
  }
});

test('Merge Queue Green Enroll keeps every real-work trigger path', () => {
  const text = read('merge-queue-green-enroll.yml');
  // Real-work wake classes: Source Validation / PR Size Guard success on a PR
  // head (enroll), CI + PR Size Guard merge-group failures (failure hold and
  // green-victim rearm), draft conversion (dequeue), blocking-label and
  // release label events (dequeue-held / enroll / hold contract), landing on
  // main (roster sweep), and the throughput_sentinel starvation dispatch.
  for (const fragment of [
    "workflows: ['Source Validation', 'CI', 'PR Size Guard']",
    'types: [converted_to_draft, labeled, unlabeled, reopened, ready_for_review]',
    'branches: [main]',
    'workflow_dispatch',
  ])
    assert.ok(text.includes(fragment), `green enroll keeps ${fragment}`);
});

test('Lane Fix Relay still gates deployment_status wakes on failure state', () => {
  const text = read('lane-fix-relay.yml');
  // 2026-11-19 audit: 59 of the relay's 100 most recent runs are
  // deployment_status wakes and every one skips — the relay acts only on
  // state == 'failure'. GitHub gives deployment_status no activity types
  // (docs: "Activity types: Not applicable"; actionlint rejects `types:`),
  // so the success/in_progress flood cannot be filtered in `on:`. The state
  // gate in the job `if` is the only filter — this pins it, and the flood is
  // a filed platform gap, not a fixable filter.
  assert.ok(
    text.includes("github.event.deployment_status.state == 'failure'"),
    'relay job still gates on deployment failure state'
  );
});

test('Lane Fix Relay keeps every real-work trigger path', () => {
  const text = read('lane-fix-relay.yml');
  // Real-work wake classes: PR-head failures of any subscribed workflow (red
  // repair), Source Validation PR success (green drafts + clear-settled-red),
  // main-head failures (red-on-main repair), failed deployments, sentry-issue
  // dispatches, hand dequeues, changes-requested / human comment reviews,
  // human review comments, and the manual backfill.
  for (const fragment of [
    'workflow_run:',
    'types: [sentry-issue]',
    'types: [dequeued]',
    'types: [submitted]',
    'types: [created]',
    'branches: [main]',
    'workflow_dispatch',
    'deployment_status:',
  ])
    assert.ok(text.includes(fragment), `lane fix relay keeps ${fragment}`);
  // Every subscribed workflow's failures can be a red-repair wake and Source
  // Validation's success is the green-draft/clear-settled-red wake, so the
  // subscription list is pinned exhaustively — pruning a name silently drops
  // a repair path. Merge-group refs are deliberately ignored (no relay path
  // handles them) and `types: [completed]` is the only activity type that
  // carries a verdict. (The relay's list is block-style YAML; the inline
  // `subscribed()` helper only fits the Green Enroll shape.)
  const relayRun = text.match(
    /\n {2}workflow_run:\n {4}workflows:\n((?: {6}- .*\n)+)(?: {4}[#b].*\n)* {4}types: \[(.*?)\]/
  );
  assert.ok(relayRun, 'relay workflow_run subscription block exists');
  assert.deepEqual(
    relayRun[1]
      .split('\n')
      .filter(line => line.startsWith('      - '))
      .map(line => line.replace(/^ {6}- /, '').trim()),
    [
      'Source Validation',
      'Fork PR Gate',
      'PR Size Guard',
      'PR Fleet Rules',
      'CI',
      'Golden Path Nightly',
      'Golden Path Prod Autofix',
      'Production Controller',
      'Changed-Evidence Test Suites',
    ]
  );
  assert.ok(
    text.includes("branches-ignore: ['gh-readonly-queue/**']"),
    'merge-group refs stay ignored'
  );
  assert.ok(relayRun[2] === 'completed', 'workflow_run types stay [completed]');
});

test('Main Red Eject uses the Gem clock for dwell and keeps actionable wakes', () => {
  const text = read('main-red-eject.yml');
  const block = text.match(/\n {2}workflow_run:\n {4}workflows: \[(.*?)\]/);
  assert.ok(block, 'workflow_run subscription list exists');
  assert.deepEqual(
    block[1].split(',').map(x => x.trim().replace(/^'|'$/g, '')),
    ['CI', 'Main Health']
  );
  assert.match(
    text,
    /repository_dispatch:\n    types: \[clock_main_red_eject\]/
  );
  assert.match(
    text,
    /github\.event\.workflow_run\.event == 'merge_group' &&\s+github\.event\.workflow_run\.conclusion == 'failure'/
  );
  assert.match(
    text,
    /if \[\[ "\$EVENT" == repository_dispatch \]\]; then\s+age=.*\n\s+\(\( age > 2700 \)\)/
  );
  assert.match(
    text,
    /name: Free a stuck queue head\n\s+if: .*github\.event_name == 'repository_dispatch'/
  );
  assert.ok(text.includes('types: [closed]'));
  // Manual stuck-head / reopen commands and the plan/apply dispatches are
  // operator-only wake classes.
  assert.ok(text.includes('workflow_dispatch'));
});
