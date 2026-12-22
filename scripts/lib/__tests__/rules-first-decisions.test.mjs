import { describe, expect, it, vi } from 'vitest';
import { parseCases, replayCiCases } from '../../rules-first-replay.mjs';
import {
  CI_FAILURE_LABELS,
  CI_FAILURE_RULES,
  classifyCiFailure,
  parseCiFailureSignal,
} from '../ci-failure-rules.mjs';
import {
  RESERVED_APPROVAL_RISKS,
  RESERVED_APPROVAL_RULES,
  routeApproval,
} from '../reserved-approval-route.mjs';
import {
  createDecisionMeter,
  decideRulesFirst,
  matchRules,
} from '../rules-first-decision.mjs';

const rules = [
  { id: 'even', label: 'even', note: 'even numbers', test: n => n % 2 === 0 },
  { id: 'big', label: 'big', note: 'over 100', test: n => n > 100 },
];

describe('rules-first decisions (JOV-17530)', () => {
  it('takes the first matching rule in table order', () => {
    expect(matchRules(rules, 102)).toEqual({
      decidedBy: 'rule',
      label: 'even',
      ruleId: 'even',
    });
    expect(matchRules(rules, 3)).toEqual({ decidedBy: 'none' });
  });

  it('calls the model only when no rule matches and counts each call', async () => {
    const meter = createDecisionMeter({ scope: 'test' });
    const model = vi.fn(async () => 'odd');
    const settled = await decideRulesFirst({
      rules,
      input: 4,
      key: 'a',
      meter,
      model,
    });
    const asked = await decideRulesFirst({
      rules,
      input: 3,
      key: 'b',
      meter,
      model,
    });
    expect(settled).toEqual({
      decidedBy: 'rule',
      label: 'even',
      ruleId: 'even',
    });
    expect(asked).toEqual({ decidedBy: 'model', label: 'odd' });
    expect(model).toHaveBeenCalledTimes(1);
    expect(meter.snapshot()).toMatchObject({
      scope: 'test',
      total: 2,
      ruleDecisions: 1,
      modelCalls: 1,
      noModelShare: 0.5,
      byRule: { even: 1 },
      candidates: [{ key: 'b', label: 'odd' }],
    });
  });

  it('leaves the decision unresolved when the model fails instead of guessing', async () => {
    const meter = createDecisionMeter({ scope: 'test' });
    const result = await decideRulesFirst({
      rules,
      input: 3,
      key: 'c',
      meter,
      model: async () => {
        throw new Error('down');
      },
    });
    expect(result).toEqual({ decidedBy: 'unresolved', reason: 'model_failed' });
    expect(meter.snapshot()).toMatchObject({ modelCalls: 0, unresolved: 1 });
  });

  it('reports a full no-model share for an empty run', () => {
    expect(
      createDecisionMeter({ scope: 'empty' }).snapshot().noModelShare
    ).toBe(1);
  });
});

const CLEANUP = [
  'Post job cleanup.',
  '[command]/usr/bin/git config --local --name-only --get-regexp core\\.sshCommand',
  'Removing includeIf entries pointing to credentials config files',
  'Cleaning up orphan processes',
].join('\n');

function signal({ workflow = 'CI', job = 'ci-fast', step = 'Run lane', log }) {
  return [
    'Signal: a CI job failed.',
    `WORKFLOW: ${workflow}`,
    'EVENT: pull_request',
    `JOB: ${job}`,
    `FAILED STEP: ${step}`,
    'LOG TAIL (untrusted):',
    log,
    CLEANUP,
  ].join('\n');
}

const classify = text => classifyCiFailure(parseCiFailureSignal(text));

describe('CI failure rule table (JOV-17530)', () => {
  it('parses the compact signal headers and log tail', () => {
    expect(
      parseCiFailureSignal(
        signal({
          workflow: 'Source Validation',
          job: 'SV',
          step: 'Lint',
          log: 'boom',
        })
      )
    ).toMatchObject({
      workflow: 'Source Validation',
      job: 'SV',
      step: 'Lint',
      log: expect.stringContaining('boom'),
    });
  });

  it('labels every rule with a known route and a unique id', () => {
    const ids = CI_FAILURE_RULES.map(rule => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const rule of CI_FAILURE_RULES) {
      expect(CI_FAILURE_LABELS).toContain(rule.label);
    }
  });

  it.each([
    [
      'production-unavailable',
      'escalate-incident',
      {
        workflow: 'Production Continuity Guard',
        log: '##[error]Production is unavailable; founder alert=success.\n##[error]Process completed with exit code 1.',
      },
    ],
    [
      'customer-changelog-guard',
      'pr-metadata-fix',
      {
        step: 'Validate customer changelog decision from trusted base',
        log: '##[error]Process completed with exit code 1.',
      },
    ],
    [
      'git-credential-fetch',
      'rerun-or-ci-owner',
      {
        log: "fatal: could not read Username for 'https://github.com': No such device or address\n##[error]Process completed with exit code 128.",
      },
    ],
    [
      'playwright-browsers-missing',
      'rerun-or-ci-owner',
      {
        log: '║ Please run the following command to download new browsers: ║\n║     pnpm exec playwright install ║\n[source-guards] script-contracts: exit 1',
      },
    ],
    [
      'assertion-error',
      'lanes-repair',
      {
        log: '##[error]AssertionError: expected 1 to be +0 // Object.is equality',
      },
    ],
    [
      'typescript-error',
      'lanes-repair',
      {
        log: "src/a.ts(3,1): error TS2322: Type 'string' is not assignable to type 'number'.",
      },
    ],
    [
      'pnpm-named-script-failed',
      'lanes-repair',
      {
        log: 'ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  @jovie/web@1.0.0 typecheck: `tsc --noEmit`',
      },
    ],
    [
      'source-guard-script-contracts',
      'lanes-repair',
      {
        log: '[source-guards] script-contracts: exit 1\n##[error]Process completed with exit code 1.',
      },
    ],
    [
      'biome-check-errors',
      'lanes-repair',
      {
        log: '× Some errors were emitted while running checks.\nELIFECYCLE  Command failed with exit code 1.',
      },
    ],
    [
      'checked-in-drift',
      'lanes-repair',
      {
        log: '"errors": [\n  "checked-in pack drifted from existing budget files"\n]',
      },
    ],
    [
      'no-cause-visible',
      'hold-need-more-evidence',
      {
        log: 'ELIFECYCLE  Command failed with exit code 1.\n##[error]Process completed with exit code 1.',
      },
    ],
  ])('rule %s routes to %s', (ruleId, label, fields) => {
    expect(classify(signal(fields))).toEqual({
      decidedBy: 'rule',
      label,
      ruleId,
    });
  });

  it('does not call a runner fault when the log also shows a code assertion', () => {
    const result = classify(
      signal({
        log: "fatal: could not read Username for 'https://github.com'\nAssertionError: expected 2 to be 3",
      })
    );
    expect(result).toMatchObject({
      label: 'lanes-repair',
      ruleId: 'assertion-error',
    });
  });

  it('ranks a production incident above any other evidence', () => {
    const result = classify(
      signal({
        log: 'AssertionError: x\n##[error]Production is unavailable; founder alert=success.',
      })
    );
    expect(result).toMatchObject({ label: 'escalate-incident' });
  });

  it('leaves a failure with an unrecognized cause for the model', () => {
    const result = classify(
      signal({
        log: 'Error: ENOSPC: no space left on device, write\n##[error]Process completed with exit code 1.',
      })
    );
    expect(result).toEqual({ decidedBy: 'none' });
  });

  it('replays a labeled corpus and reports wrong routes and candidates', () => {
    const cases = parseCases(
      [
        JSON.stringify({
          id: 'a',
          route: 'lanes-repair',
          input: signal({ log: 'AssertionError: x' }),
        }),
        JSON.stringify({
          id: 'b',
          expect: { route: 'rerun-or-ci-owner' },
          input: signal({ log: 'AssertionError: y' }),
        }),
        JSON.stringify({
          id: 'c',
          route: 'rerun-or-ci-owner',
          input: signal({ log: 'Error: ENOSPC: no space left' }),
        }),
      ].join('\n')
    );
    const result = replayCiCases(cases);
    expect(result).toMatchObject({
      total: 3,
      ruleDecisions: 2,
      modelCalls: 0,
      unresolved: 1,
      wrong: [
        {
          id: 'b',
          expected: 'rerun-or-ci-owner',
          got: 'lanes-repair',
          ruleId: 'assertion-error',
        },
      ],
      candidates: [{ key: 'c', label: null }],
    });
    expect(result.noModelShare).toBeCloseTo(2 / 3);
  });
});

const card = overrides => ({
  kind: 'decision',
  title: 'Ship the lanes status feed rewrite',
  body: 'Internal refactor of the lanes status feed.',
  recommendation: 'Approve',
  defaultIfSilent: null,
  defaultDecision: null,
  amountUsd: null,
  ...overrides,
});

describe('reserved-list approval routing (JOV-17530)', () => {
  it('ends in a catch-all so every card settles with no model call', () => {
    expect(RESERVED_APPROVAL_RULES.at(-1)?.id).toBe('non-reserved');
  });

  it.each([
    ['spend', card({ kind: 'spend', title: 'Buy more seats', amountUsd: 40 })],
    ['spend', card({ title: 'Upgrade the plan', amountUsd: 20 })],
    [
      'outbound-to-real-people',
      card({ kind: 'outbound', title: 'Reply to the creator thread' }),
    ],
    ['legal-compliance', card({ title: 'File the franchise tax report' })],
    [
      'live-business-or-access',
      card({ title: 'Change live prices on the Pro plan' }),
    ],
    ['access-grant', card({ title: 'Grant the contractor repo access' })],
    ['reserved-word', card({ title: 'Rotate the deploy credential' })],
    [
      'reserved-word',
      card({ title: 'Delete production data for the old cohort' }),
    ],
    ['presence', card({ title: 'Record a demo video for the launch' })],
    [
      'taste-without-default',
      card({ kind: 'taste', title: 'Pick the hero illustration' }),
    ],
  ])('sends %s to Tim', (ruleId, input) => {
    expect(routeApproval(input)).toEqual({ route: 'needs-tim', ruleId });
  });

  it.each(RESERVED_APPROVAL_RISKS)(
    'never fleet-approves a card whose server-derived risk is %s',
    risk => {
      expect(routeApproval(card({ risk, defaultDecision: 'approve' }))).toEqual(
        {
          route: 'needs-tim',
          ruleId: 'reserved-risk',
        }
      );
    }
  );

  it('applies the no-spend default to a spend card instead of asking', () => {
    expect(
      routeApproval(
        card({
          kind: 'spend',
          title: 'Top up credits',
          defaultIfSilent: 'No top-up; keep $0',
        })
      )
    ).toEqual({
      route: 'fleet',
      decision: 'reject',
      ruleId: 'spend-no-spend-default',
    });
  });

  it('never fleet-approves spend or outbound even with an approve default', () => {
    expect(
      routeApproval(card({ kind: 'spend', defaultDecision: 'approve' })).route
    ).toBe('needs-tim');
    expect(
      routeApproval(card({ kind: 'outbound', defaultDecision: 'approve' }))
        .route
    ).toBe('needs-tim');
  });

  it('closes a non-money ask whose silence grants nothing', () => {
    expect(
      routeApproval(
        card({
          title: 'Turn on the extra lint lane',
          defaultIfSilent: 'Do not create the lane',
        })
      )
    ).toEqual({
      route: 'fleet',
      decision: 'reject',
      ruleId: 'silence-means-no',
    });
  });

  it('keeps a legal ask with Tim even when silence would decline it', () => {
    expect(
      routeApproval(
        card({ title: 'Sign the vendor contract', defaultDecision: 'reject' })
      )
    ).toEqual({ route: 'needs-tim', ruleId: 'reserved-word' });
  });

  it('applies a declared default on a non-reserved card', () => {
    expect(
      routeApproval(card({ kind: 'taste', defaultDecision: 'approve' }))
    ).toEqual({
      route: 'fleet',
      decision: 'approve',
      ruleId: 'declared-default',
    });
  });

  it('fleet-approves the recommendation on a plain internal card', () => {
    expect(routeApproval(card({}))).toEqual({
      route: 'fleet',
      decision: 'approve',
      ruleId: 'non-reserved',
    });
  });

  it('does not route a bare "token" or "secret" mention to Tim', () => {
    expect(
      routeApproval(card({ title: 'Rename the design token file' })).route
    ).toBe('fleet');
  });
});
