// ci-lane: script-contract-vitest
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildSizeGuardOverrideCheckRun,
  buildValidatedSizeGuardCheckRun,
  isSizeGuardOptOutLabel,
  PR_SIZE_GUARD_CHECK_NAME,
  SIZE_GUARD_OPT_OUT_LABELS,
} from '../pr-size-guard-label-override.mjs';
import {
  evaluateSizeGuardLabelProvenance,
  TRUSTED_SIZE_GUARD_LABEL_BOTS,
} from '../pr-size-guard-label-provenance.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const SIZE_GUARD_WORKFLOW = resolve(
  REPO_ROOT,
  '.github/workflows/pr-size-guard.yml'
);
const OVERRIDE_WORKFLOW = resolve(
  REPO_ROOT,
  '.github/workflows/pr-size-guard-label-override.yml'
);

describe('pr-size-guard label override helpers', () => {
  it('recognizes only big-pr and codemod as opt-out labels', () => {
    expect(SIZE_GUARD_OPT_OUT_LABELS).toEqual(['big-pr', 'codemod']);
    expect(isSizeGuardOptOutLabel('big-pr')).toBe(true);
    expect(isSizeGuardOptOutLabel('codemod')).toBe(true);
    expect(isSizeGuardOptOutLabel('merge-queue')).toBe(false);
    expect(isSizeGuardOptOutLabel('testing')).toBe(false);
  });

  it('builds a completed success check-run for the PR Size Guard context', () => {
    const payload = buildSizeGuardOverrideCheckRun({
      headSha: 'abc123def456',
      label: 'big-pr',
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    });

    expect(payload.name).toBe(PR_SIZE_GUARD_CHECK_NAME);
    expect(payload.head_sha).toBe('abc123def456');
    expect(payload.status).toBe('completed');
    expect(payload.conclusion).toBe('success');
    expect(payload.output.title).toContain('Opt-out');
    expect(payload.output.summary).toContain('`big-pr`');
    expect(payload.output.summary).toContain('not recomputed');
  });

  it('rejects unsupported labels and missing head sha', () => {
    expect(() =>
      buildSizeGuardOverrideCheckRun({
        headSha: 'abc',
        label: 'testing',
        runUrl: 'https://example.com',
      })
    ).toThrow(/unsupported opt-out label/);

    expect(() =>
      buildSizeGuardOverrideCheckRun({
        headSha: '',
        label: 'big-pr',
        runUrl: 'https://example.com',
      })
    ).toThrow(/headSha is required/);
  });

  it('builds a success check only for a recomputed integration-train policy', () => {
    const payload = buildValidatedSizeGuardCheckRun({
      headSha: 'abc123def456',
      policy: 'integration-train',
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/2',
    });
    expect(payload.conclusion).toBe('success');
    expect(payload.output.title).toContain('integration train');
    expect(() =>
      buildValidatedSizeGuardCheckRun({
        headSha: 'abc',
        policy: 'big-pr',
        runUrl: '',
      })
    ).toThrow(/unsupported validated policy/);
  });
});

describe('pr-size-guard workflow invariants (JOV-3580 + label override)', () => {
  it('counts source files from the checked-out merge base, not the shared API quota', () => {
    const workflow = readFileSync(SIZE_GUARD_WORKFLOW, 'utf8');
    const override = readFileSync(OVERRIDE_WORKFLOW, 'utf8');
    const sizeStep = workflow.slice(
      workflow.indexOf('- name: Enforce size cap')
    );

    // 2026-10-11 20:07Z: the repo GITHUB_TOKEN quota hit zero and this
    // required check failed red on `pulls/<n>/files`. The job already holds
    // the full history and the exact merge base, so count locally.
    expect(sizeStep).toContain(
      'PR_DIFF_BASE: ${{ steps.pr-merge-base.outputs.sha }}'
    );
    expect(sizeStep).toContain(
      '"diff", "--numstat", "-z", "-M", process.argv[1], "HEAD"'
    );
    expect(sizeStep).not.toContain('pulls/$PR/files');
    expect(sizeStep).not.toMatch(/\bgh (?:api|pr)\b/);
    expect(workflow).not.toContain('gh pr view "$PR" -R "$REPO" --json files');
    expect(override).toContain('for attempt in 1 2 3; do');
    expect(override).toContain('[[ "$attempt" -eq 3 ]]');
    expect(override).toContain("invalid character '<'");
  });

  it('keeps the primary size guard off labeled events', () => {
    const workflow = readFileSync(SIZE_GUARD_WORKFLOW, 'utf8');

    expect(workflow).toContain(
      'types: [opened, synchronize, reopened, edited]'
    );
    expect(workflow).not.toContain('ready_for_review');
    expect(workflow).not.toMatch(/types:\s*\[[^\]]*labeled/);
    expect(workflow).toContain(
      "group: pr-size-${{ github.event_name == 'merge_group' && github.event.merge_group.head_sha || format('{0}-{1}', github.event.pull_request.number, github.run_id) }}"
    );
    // A shared per-PR group lets GitHub cancel the older pending run when a
    // second queues; pull_request groups must stay unique per run.
    expect(workflow).not.toMatch(
      /group: pr-size-\$\{\{[^\n]*pull_request\.number \}\}\s*$/m
    );
    expect(workflow).toContain(
      "cancel-in-progress: ${{ github.event_name == 'merge_group' }}"
    );
    // #14501: pull_request runs must never cancel — duplicate same-head-SHA
    // runs (opened + synchronize, or a duplicate webhook delivery) share the
    // per-PR group, and GitHub's rollup can pin the CANCELLED run as latest
    // for this required context (JOV-3580). merge_group still cancels.
    expect(workflow).not.toContain('cancel-in-progress: true');
    expect(workflow).toContain('JOV-3580');
  });

  it('uses a separate labeled workflow that posts a PR Size Guard check override', () => {
    const workflow = readFileSync(OVERRIDE_WORKFLOW, 'utf8');

    expect(workflow).toContain('pull_request_target:');
    expect(workflow).not.toMatch(/^\s+pull_request:\s*$/m);
    expect(workflow).toContain('types: [labeled]');
    expect(workflow).toContain("github.event.label.name == 'big-pr'");
    expect(workflow).toContain("github.event.label.name == 'codemod'");
    expect(workflow).toContain(
      "github.event.label.name == 'integration-train'"
    );
    expect(workflow).toContain('node scripts/lib/pr-size-guard-policy.mjs');
    expect(workflow).toContain('checks: write');
    expect(workflow).toContain('persist-credentials: false');
    expect(workflow).toContain(
      'group: pr-size-label-override-${{ github.event.pull_request.number }}'
    );
    expect(workflow).toContain('cancel-in-progress: false');
    expect(workflow).not.toContain(
      'group: pr-size-${{ github.event.pull_request.number }}'
    );
    expect(workflow).toContain('node scripts/pr-size-guard-label-override.mjs');
    expect(workflow).toContain('JOV-3580');
  });

  it('executes checks-write policy code from the immutable workflow commit', () => {
    const workflow = readFileSync(OVERRIDE_WORKFLOW, 'utf8');

    expect(workflow).toContain('ref: ${{ github.workflow_sha }}');
    expect(workflow).toContain(
      'exact trusted commit that supplied this workflow'
    );
    expect(workflow).toContain('stale PR base or PR-controlled head');
    expect(workflow).not.toContain(
      'ref: ${{ github.event.pull_request.base.sha }}'
    );
    expect(workflow).not.toContain(
      'ref: ${{ github.event.pull_request.head.sha }}'
    );
  });

  it('does not skip the job before supported-label step conditions can run', () => {
    const workflow = readFileSync(OVERRIDE_WORKFLOW, 'utf8');
    const jobHeader = workflow.slice(
      workflow.indexOf('  override:'),
      workflow.indexOf('    steps:')
    );
    const privilegedSteps = workflow.slice(workflow.indexOf('    steps:'));

    // GitHub skipped the entire job for an integration-train labeled event in
    // runs 29210018465 and 29210083985. Keep the job schedulable, then gate
    // every privileged step on the exact supported labels instead.
    expect(jobHeader).not.toMatch(/^\s+if:/m);
    expect(
      privilegedSteps.match(/github\.event\.label\.name == 'big-pr'/g)
    ).toHaveLength(3);
    expect(
      privilegedSteps.match(/github\.event\.label\.name == 'codemod'/g)
    ).toHaveLength(3);
    expect(
      privilegedSteps.match(
        /github\.event\.label\.name == 'integration-train'/g
      )
    ).toHaveLength(5);
    expect(privilegedSteps.match(/^\s+if:/gm)).toHaveLength(4);
  });

  it('requires trusted sender provenance before posting the override', () => {
    const workflow = readFileSync(OVERRIDE_WORKFLOW, 'utf8');

    expect(workflow).toContain('id: provenance');
    expect(workflow).toContain(
      'node scripts/lib/pr-size-guard-label-provenance.mjs'
    );
    expect(workflow).toContain('ACTOR: ${{ github.event.sender.login }}');
    expect(workflow).toContain("steps.provenance.outputs.allowed == 'true'");
    expect(workflow.indexOf('id: provenance')).toBeLessThan(
      workflow.indexOf('node scripts/lib/pr-size-guard-policy.mjs')
    );
    expect(workflow.indexOf('id: provenance')).toBeLessThan(
      workflow.indexOf('node scripts/pr-size-guard-label-override.mjs')
    );
  });
});

describe('pr-size-guard label provenance', () => {
  it('allowlists only the mechanical bot actors that apply real codemod labels', () => {
    expect(TRUSTED_SIZE_GUARD_LABEL_BOTS).toEqual([
      'jovie-bot[bot]',
      'jovie-ci-lane[bot]',
      'jovie-symphony-lane[bot]',
      'jovie-agents-lane[bot]',
      'claude[bot]',
    ]);
  });

  it('honors trusted bots and write-capable collaborators', () => {
    expect(
      evaluateSizeGuardLabelProvenance({ actor: 'jovie-bot[bot]' })
    ).toEqual({ allowed: true, reason: 'trusted-bot' });
    expect(evaluateSizeGuardLabelProvenance({ actor: 'Claude[bot]' })).toEqual({
      allowed: true,
      reason: 'trusted-bot',
    });
    expect(
      evaluateSizeGuardLabelProvenance({
        actor: 'timwhite',
        permission: 'write',
      })
    ).toEqual({ allowed: true, reason: 'trusted-collaborator' });
    expect(
      evaluateSizeGuardLabelProvenance({
        actor: 'timwhite',
        permission: 'admin',
      })
    ).toEqual({ allowed: true, reason: 'trusted-collaborator' });
  });

  it('refuses missing actors, triage-only humans, and unknown bots', () => {
    expect(evaluateSizeGuardLabelProvenance({ actor: '' })).toEqual({
      allowed: false,
      reason: 'missing-actor',
    });
    expect(
      evaluateSizeGuardLabelProvenance({
        actor: 'random-user',
        permission: 'triage',
      })
    ).toEqual({ allowed: false, reason: 'untrusted-actor' });
    expect(
      evaluateSizeGuardLabelProvenance({ actor: 'dependabot[bot]' })
    ).toEqual({ allowed: false, reason: 'untrusted-actor' });
    expect(
      evaluateSizeGuardLabelProvenance({ actor: 'coderabbitai[bot]' })
    ).toEqual({ allowed: false, reason: 'untrusted-actor' });
    expect(
      evaluateSizeGuardLabelProvenance({ actor: 'github-actions[bot]' })
    ).toEqual({ allowed: false, reason: 'untrusted-actor' });
  });
});
