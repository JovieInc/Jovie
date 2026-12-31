// biome-ignore-all format: keep origin/main layout under PR Size Guard
import { execFile, spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { describe, expect, it, vi } from 'vitest';
import { classifyProductionMarkerEvidence } from '../../../.github/scripts/production-marker-state.mjs';
import {
  CANONICAL_NATIVE_MUTATION_ACTOR,
  canAcceptExactHeadQueueReceipt,
  DEFAULT_MERGE_QUEUE_BACKEND,
  dequeuePullRequest,
  ejectedWithoutRepair,
  enrollPullRequest,
  explainExactHeadAdmissionSelector,
  explainExactHeadQueueReceipt,
  formatBackendFailure,
  HARD_HOLD_LABELS,
  hasAuthoritativeExactHeadQueueReceipt,
  listPullRequestQueueStates,
  preflightMergeQueue,
  proveCanonicalMembership,
  proveExactHeadQueueReceipt,
  reconcileDraftQueueEntry,
  resolveMergeQueueBackend,
  runCli,
  SELECTOR_BLOCKING_LABELS,
  validateNativePreflightEvidence,
} from '../../merge-queue-backend.mjs';
import {
  attestationMatchesControllerRepair,
  renderControllerRepairAttestation,
} from '../controller-repair-attestation.mjs';
import {
  crossFamilyGraphqlReviewThreads,
  crossFamilyRestPayload,
} from './helpers/merge-queue-cross-family-github.mjs';

const REPOSITORY = 'JovieInc/Jovie';
const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const RULESET_ID = 10512119;
const HEAD = 'a'.repeat(40);
const OTHER_HEAD = 'b'.repeat(40);
const PR_ID = 'PR_kwDO_native_pr';
const ENTRY_ID = 'MQE_kwDO_native_entry';
const QUEUE_ENTRY = {
  id: ENTRY_ID,
  state: 'QUEUED',
  position: 1,
  enqueuedAt: '2026-07-15T00:00:00Z',
};
const AUTO_MERGE = { enabledAt: '2026-07-15T00:00:00Z' };
const VALID_REPOSITORY = Object.freeze(
  JSON.parse(
    '{"default_branch":"main","allow_auto_merge":true,"allow_squash_merge":true}'
  )
);
const VALID_RULESET = Object.freeze(
  JSON.parse(
    `{"id":${RULESET_ID},"enforcement":"active","target":"branch","conditions":{"ref_name":{"include":["refs/heads/main"],"exclude":[]}},"bypass_actors":[],"rules":[{"type":"required_status_checks","parameters":{"strict_required_status_checks_policy":false,"required_status_checks":[{"context":"PR Ready"},{"context":"Migration Guard"},{"context":"Fork PR Gate"},{"context":"PR Size Guard"},{"context":"check-vercel-function-size"},{"context":"Company guards"}]}},{"type":"merge_queue","parameters":{"check_response_timeout_minutes":30,"grouping_strategy":"HEADGREEN","max_entries_to_build":4,"max_entries_to_merge":10,"merge_method":"SQUASH","min_entries_to_merge":1,"min_entries_to_merge_wait_minutes":0}}]}`
  )
);
const VALID_WORKFLOW = `name: CI
on:
  pull_request:
    branches: [main]
  merge_group:
    types: [checks_requested]
`;
const VALID_BRANCH_PROTECTION_REF = Object.freeze({
  name: 'main',
  branchProtectionRule: null,
});
/** @type {{
  checkResponseTimeout: number,
  maximumEntriesToBuild: number,
  maximumEntriesToMerge: number,
  mergeMethod: string,
  minimumEntriesToMerge: number,
  minimumEntriesToMergeWaitTime: number,
}} */
const VALID_LIVE_QUEUE_CONFIGURATION = Object.freeze({
  checkResponseTimeout: 1800,
  maximumEntriesToBuild: 4,
  maximumEntriesToMerge: 10,
  mergeMethod: 'SQUASH',
  minimumEntriesToMerge: 1,
  minimumEntriesToMergeWaitTime: 0,
});
function prState(overrides = {}) {
  return {
    id: PR_ID,
    number: 14359,
    state: 'OPEN',
    isDraft: false,
    baseRefName: 'main',
    headRefOid: HEAD,
    labels: { nodes: [] },
    isInMergeQueue: false,
    mergeQueueEntry: null,
    autoMergeRequest: null,
    ...overrides,
  };
}
const nativeStatePayload = state => ({
  data: { repository: { pullRequest: state } },
});
const ok = (/** @type {unknown} */ stdout = '') => ({
  code: 0,
  stdout: typeof stdout === 'string' ? stdout : JSON.stringify(stdout),
  stderr: '',
});
const queryText = args => args.find(arg => arg.startsWith('query=')) ?? '';
function canonicalMembership(state) {
  return nativeStatePayload({
    ...state,
    mergeQueueEntry: {
      ...state.mergeQueueEntry,
      enqueuer: { __typename: 'Bot', login: 'jovie-bot' },
    },
    timelineItems: {
      nodes: [
        {
          __typename: 'AddedToMergeQueueEvent',
          id: 'event-current',
          createdAt: QUEUE_ENTRY.enqueuedAt,
          actor: { __typename: 'Bot', login: 'jovie-bot' },
          enqueuer: { login: CANONICAL_NATIVE_MUTATION_ACTOR },
        },
      ],
      pageInfo: { hasNextPage: false },
    },
  });
}
function createNativeRunner({
  ruleset = VALID_RULESET,
  repository = VALID_REPOSITORY,
  workflow = VALID_WORKFLOW,
  branchProtectionRef = VALID_BRANCH_PROTECTION_REF,
  liveQueueConfiguration = VALID_LIVE_QUEUE_CONFIGURATION,
  bypassAggregatePayload = null,
  states = [],
  membershipPayload = null,
  listPages = null,
  enableResult = ok({ data: {} }),
  ejectionTimeline = [],
  crossFamily = { comments: [], reviews: [], threads: [] },
  viewerPayload = /** @type {unknown} */ ({
    data: { viewer: { login: CANONICAL_NATIVE_MUTATION_ACTOR } },
  }),
} = {}) {
  const stateQueue = [...states];
  let lastState;
  const restResponses = new Map([
    [`repos/${REPOSITORY}/rulesets/${RULESET_ID}`, ruleset],
    [`repos/${REPOSITORY}`, repository],
  ]);
  return vi.fn(async args => {
    if (args[0] === 'api' && restResponses.has(args[1]))
      return ok(restResponses.get(args[1]));
    const crossFamilyRest = crossFamilyRestPayload(
      args,
      crossFamily.comments,
      crossFamily.reviews
    );
    if (crossFamilyRest !== undefined) return ok(crossFamilyRest);
    if (args.some(arg => arg.includes('/contents/.github/workflows/ci.yml'))) {
      return ok(workflow);
    }

    const query = queryText(args);
    const crossFamilyGql = crossFamilyGraphqlReviewThreads(
      args,
      crossFamily.threads
    );
    if (crossFamilyGql) return ok({ data: crossFamilyGql });
    if (query.includes('MergeQueueNativeMutationActor')) {
      return ok(viewerPayload);
    }
    if (query.includes('MergeQueueBypassActorAggregate')) {
      return ok(bypassAggregatePayload);
    }
    if (query.includes('MergeQueueBranchProtection')) {
      return ok({ data: { repository: { ref: branchProtectionRef } } });
    }
    if (query.includes('MergeQueueLiveConfiguration')) {
      return ok({
        data: {
          repository: {
            mergeQueue:
              liveQueueConfiguration === null
                ? null
                : { configuration: liveQueueConfiguration },
          },
        },
      });
    }
    if (query.includes('MergeQueueOpenPullRequestStates')) {
      return ok(
        listPages ?? [
          {
            data: {
              repository: {
                pullRequests: {
                  nodes: stateQueue,
                  pageInfo: { hasNextPage: false },
                },
              },
            },
          },
        ]
      );
    }
    if (query.includes('MergeQueueEjectionHistory')) {
      return ok({
        data: {
          repository: {
            pullRequest: { timelineItems: { nodes: ejectionTimeline } },
          },
        },
      });
    }
    if (query.includes('MergeQueueCanonicalMembership')) {
      return ok(membershipPayload ?? canonicalMembership(lastState));
    }
    if (query.includes('MergeQueuePullRequestState')) {
      const state = stateQueue.shift();
      if (!state) throw new Error('Test runner exhausted PR states');
      lastState = state;
      return ok(nativeStatePayload(state));
    }
    if (query.includes('enablePullRequestAutoMerge')) return enableResult;
    if (
      query.includes('dequeuePullRequest') ||
      query.includes('disablePullRequestAutoMerge')
    )
      return ok({ data: {} });
    throw new Error(`Unexpected gh command: ${args.join(' ')}`);
  });
}

function nativeOptions(runner, overrides = {}) {
  return {
    backend: 'native',
    repository: REPOSITORY,
    number: 14359,
    runner,
    ...overrides,
  };
}

const enroll = (runner, overrides) =>
  enrollPullRequest(
    nativeOptions(runner, { expectedHeadOid: HEAD, ...overrides })
  );
const dequeue = runner => dequeuePullRequest(nativeOptions(runner));
const invokedEnrollment = runner =>
  runner.mock.calls.some(([args]) =>
    queryText(args).includes('enablePullRequestAutoMerge')
  );
const invokedNativeMutation = runner =>
  runner.mock.calls.some(([args]) =>
    /enablePullRequestAutoMerge|dequeuePullRequest|disablePullRequestAutoMerge/.test(
      queryText(args)
    )
  );
const invokedMutationActorCheck = runner =>
  runner.mock.calls.some(([args]) =>
    queryText(args).includes('MergeQueueNativeMutationActor')
  );

function readRepoFile(path) {
  return readFileSync(resolve(REPO_ROOT, path), 'utf8');
}

function exactProductionMarkerEvidence({
  evidenceSha = HEAD,
  markerSha = evidenceSha,
  expired = false,
  conclusion = 'success',
  runRepository = REPOSITORY,
} = {}) {
  const workflowId = 9876;
  const controllerRun = 54321;
  return {
    sha: evidenceSha,
    repo: REPOSITORY,
    controllerWorkflowId: workflowId,
    markers: [
      {
        artifact: {
          id: 777,
          name: `production-generation-verified-${markerSha}`,
          expired,
          workflowRunId: controllerRun,
        },
        payload: {
          sha: markerSha,
          deploymentId: 'dpl_ExactProduction123',
          controllerRun: String(controllerRun),
          controllerAttempt: '1',
        },
        attemptRun: {
          id: controllerRun,
          run_attempt: 1,
          workflow_id: workflowId,
          path: '.github/workflows/production-controller.yml',
          head_sha: markerSha,
          head_branch: 'main',
          head_repository: { full_name: runRepository },
          event: 'workflow_run',
          status: 'completed',
          conclusion,
        },
        attemptJobs: [
          {
            id: 999,
            name: 'Production Verified',
            run_id: controllerRun,
            run_attempt: 1,
            head_sha: markerSha,
            head_branch: 'main',
            status: 'completed',
            conclusion: 'success',
          },
        ],
      },
    ],
    recoveryArtifacts: [],
  };
}

function executeHoldIntakePreflight({
  closureIntakeAllowed,
  cohortIntakeAllowed,
  closureStatus = undefined,
  closureReasons = undefined,
}) {
  const receipt = {
    schema: 'jovie-fleet-gate/v1',
    observedAt: new Date().toISOString(),
    state: 'AMBER',
    promotionMode: 'hold-intake',
    reasons: [{ code: 'production-deployment-unbound' }],
    reviewAdmission: {
      allowed: true,
      required: true,
      authority: 'Gem',
      scope: 'exact-main-head',
      headSha: HEAD,
      reviewer: 'Gem',
      reason: 'fresh-exact-head-independent-review',
      reviewId: 'test-exact-main-review',
      observedAt: new Date().toISOString(),
    },
    signals: {
      main: { status: 'green', sha: HEAD },
      production: { status: 'green' },
      controller: { status: 'green' },
      integrity: { status: 'clear' },
    },
    promotionAdmission: { allowed: false },
    isolatedPromotionAdmission: { allowed: false },
    productionUnboundRepairAdmission: {
      allowed: true,
      condition: 'production-deployment-unbound',
      mainSha: HEAD,
      deployedSha: OTHER_HEAD,
      maxConcurrent: 1,
      deploymentsAllowed: false,
    },
    closureAdmission: {
      allowed: closureIntakeAllowed,
      authority: 'Summer',
      status: closureStatus ?? (closureIntakeAllowed ? 'healthy' : 'red'),
      newIssueIntakeAllowed: closureIntakeAllowed,
      newImplementationAllowed: closureIntakeAllowed,
      fallbackPrGenerationAllowed: closureIntakeAllowed,
      promotionContinues: true,
      remediationContinues: true,
      ...(closureReasons ? { reasons: closureReasons } : {}),
    },
    alreadyAdmittedCohort: {
      preserve: true,
      newIntakeAllowed: cohortIntakeAllowed,
    },
  };
  return spawnSync('bash', ['scripts/drain-pr-queue.sh'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      DRY_RUN: '1',
      DRAIN_PROMOTION_MODE: 'hold-intake',
      DRAIN_FLEET_GATE_B64: Buffer.from(JSON.stringify(receipt)).toString(
        'base64'
      ),
      DRAIN_MAX_SECONDS: '10',
      DRAIN_ISOLATION_EVAL_TIMEOUT_SECONDS: '1',
      FLEET_HOLD_TTL_SECONDS: '0',
    },
  });
}

describe('merge queue backend resolution', () => {
  it.each([
    ['normal', 0],
    ['hold-intake', 0],
    ['draft-only', 0],
    ['controller-repair-only', 1],
    ['isolated-only', 1],
    ['deferred-release-only', 1],
  ])('the real drain preserves pending intent only for unleased mode %s', (mode, expectedStatus) => {
    const drain = readFileSync(
      join(REPO_ROOT, 'scripts/drain-pr-queue.sh'),
      'utf8'
    );
    const expression = drain.match(
      /if ! jq -e --arg expected_head "\$expected_head" --arg promotion_mode "\$DRAIN_PROMOTION_MODE" '([\s\S]*?)' <<</
    )?.[1];
    expect(expression).toBeTruthy();
    const result = spawnSync(
      'jq',
      [
        '-e',
        '--arg',
        'expected_head',
        HEAD,
        '--arg',
        'promotion_mode',
        mode,
        expression ?? 'error("missing predicate")',
      ],
      {
        encoding: 'utf8',
        input: JSON.stringify({
          disposition: 'auto-merge-pending',
          state: {
            state: 'OPEN',
            isDraft: false,
            headRefOid: HEAD,
            isInMergeQueue: false,
            mergeQueueEntry: null,
            autoMergeRequest: AUTO_MERGE,
          },
        }),
      }
    );
    expect(result.status, result.stderr).toBe(expectedStatus);
  });

  it('defaults bare callers to the live native backend', () => {
    expect(DEFAULT_MERGE_QUEUE_BACKEND).toBe('native');
    expect(resolveMergeQueueBackend()).toBe('native');
    expect(resolveMergeQueueBackend('native')).toBe('native');
  });

  it.each([
    'graphite',
    'github',
  ])('rejects retired or unknown backend %s before any command can run', async backend => {
    const runner = vi.fn();
    await expect(
      preflightMergeQueue({ backend, repository: REPOSITORY, runner })
    ).rejects.toMatchObject({ code: 'unknown_backend' });
    expect(runner).not.toHaveBeenCalled();
  });

  it('refuses native CLI mutation without the dedicated authorization', async () => {
    const runner = vi.fn();
    await expect(
      runCli(['enroll', '14359', HEAD], {
        env: { MERGE_QUEUE_BACKEND: 'native', GITHUB_REPOSITORY: REPOSITORY },
        runner,
        write: vi.fn(),
      })
    ).rejects.toMatchObject({ code: 'native_mutation_unauthorized' });
    expect(runner).not.toHaveBeenCalled();
  });

  it('refuses the retired Auto-Enroll live drain even with a token', () => {
    const result = spawnSync('bash', ['scripts/drain-pr-queue.sh'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        DRAIN_MUTATION_AUTHORIZATION: 'merge-queue-autoenroll',
        GH_MUTATION_TOKEN: 'writer-token-fixture',
        GH_TOKEN: 'read-token-fixture',
      },
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(
      'Merge Queue Auto-Enroll is retired'
    );
  });
});

describe('queue workflow mutation safety', () => {
  it('accepts the canonical healthy closure receipt during production-unbound repair', () => {
    const result = executeHoldIntakePreflight({
      closureIntakeAllowed: true,
      cohortIntakeAllowed: true,
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(
      'FLEET_HOLD_TTL_SECONDS must be an integer from 1 through 3600'
    );
    expect(result.stderr).not.toContain(
      'Fleet receipt does not authorize promotion mode hold-intake'
    );
  });

  it('accepts Summer stop-line hold-intake while keeping promotion and remediation live', () => {
    const result = executeHoldIntakePreflight({
      closureIntakeAllowed: false,
      cohortIntakeAllowed: false,
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(
      'FLEET_HOLD_TTL_SECONDS must be an integer from 1 through 3600'
    );
    expect(result.stderr).not.toContain(
      'Fleet receipt does not authorize promotion mode hold-intake'
    );
  });

  it('rejects a hold-intake receipt whose cohort contradicts Summer intake authority', () => {
    const result = executeHoldIntakePreflight({
      closureIntakeAllowed: false,
      cohortIntakeAllowed: true,
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(
      'Fleet receipt does not authorize promotion mode hold-intake'
    );
  });

  it('accepts issue-blocked red hold-intake while promotion stays held', () => {
    const result = executeHoldIntakePreflight({
      closureIntakeAllowed: true,
      cohortIntakeAllowed: true,
      closureStatus: 'red',
      closureReasons: [
        'queue-controller-red-over-10m',
        'unclassified-open-pr-over-15m',
      ],
    });

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(
      'FLEET_HOLD_TTL_SECONDS must be an integer from 1 through 3600'
    );
    expect(result.stderr).not.toContain(
      'Fleet receipt does not authorize promotion mode hold-intake'
    );
  });
  it('accepts only exact trusted production marker evidence at the checkpoint', () => {
    expect(
      classifyProductionMarkerEvidence(exactProductionMarkerEvidence())
    ).toMatchObject({
      state: 'verified',
      reason: 'exact_attempt_verified',
    });

    const rejected = [
      exactProductionMarkerEvidence({ expired: true }),
      exactProductionMarkerEvidence({
        evidenceSha: OTHER_HEAD,
        markerSha: HEAD,
      }),
      exactProductionMarkerEvidence({ runRepository: 'attacker/fork' }),
      exactProductionMarkerEvidence({ conclusion: 'failure' }),
      exactProductionMarkerEvidence({ conclusion: 'cancelled' }),
    ].map(evidence => classifyProductionMarkerEvidence(evidence));

    expect(rejected).toHaveLength(5);
    expect(rejected.every(result => result.state !== 'verified')).toBe(true);
    expect(rejected.map(result => result.reason)).toEqual([
      'malformed_or_contradictory_marker',
      'malformed_or_contradictory_marker',
      'contradictory_marker_attempt',
      'unsafe_or_contradictory_rollback',
      'unsafe_or_contradictory_rollback',
    ]);
  });

  it('keeps the controller repair escape exact, independently owned, and expiring', () => {
    const now = Date.parse('2026-09-06T18:00:00.000Z');
    const changedPathsSha256 = 'c'.repeat(64);
    const reviewId = 'github-review-17219';
    const body = renderControllerRepairAttestation(
      {
        schema: 'jovie-controller-repair-attestation/v1',
        kind: 'controller-runtime-repair',
        condition: 'controller-failure',
        repository: REPOSITORY,
        pr: 16546,
        head: HEAD,
        mainSha: OTHER_HEAD,
        reviewAuthority: 'github-approved-collaborator',
        reviewId,
        reviewedHead: HEAD,
        changedPathsSha256,
        issuedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 15 * 60_000).toISOString(),
        deploymentsAllowed: false,
        runtimeActivationAllowed: false,
      },
      now
    );
    const exactScope = {
      repository: REPOSITORY,
      pr: 16546,
      head: HEAD,
      mainSha: OTHER_HEAD,
      changedPathsSha256,
      reviewId,
    };

    expect(
      attestationMatchesControllerRepair(body, {
        ...exactScope,
        minimumValidForMs: 2 * 60_000,
        now: now + 10 * 60_000,
      })
    ).toBe(true);
    expect(
      attestationMatchesControllerRepair(body, {
        ...exactScope,
        minimumValidForMs: 1,
        now: now + 15 * 60_000 + 1,
      })
    ).toBe(false);
    expect(
      attestationMatchesControllerRepair(body, {
        ...exactScope,
        head: OTHER_HEAD,
        minimumValidForMs: 1,
        now: now + 10 * 60_000,
      })
    ).toBe(false);
    expect(
      attestationMatchesControllerRepair(body, {
        ...exactScope,
        reviewId: 'github-review-99999',
        minimumValidForMs: 1,
        now: now + 10 * 60_000,
      })
    ).toBe(false);
  });

  it('takes controller repair authority from a GitHub review, never the retired Seer check', async () => {
    const attestation = await import('../controller-repair-attestation.mjs');
    expect(Object.keys(attestation).filter(name => /seer/i.test(name))).toEqual([]);
  });
});

describe('native live preflight', () => {
  function aggregateRuleset() {
    const ruleset = {
      ...structuredClone(VALID_RULESET),
      node_id: 'RRS_native_ruleset',
      name: 'Main Branch Protection',
      source_type: 'Repository',
      source: REPOSITORY,
      updated_at: '2026-10-04T13:22:46Z',
    };
    delete ruleset.bypass_actors;
    return ruleset;
  }
  function aggregateProof() {
    return {
      schema: 'jovie-native-bypass-aggregate/v2',
      observedAt: new Date().toISOString(),
      response: { data: {
        viewer: { login: CANONICAL_NATIVE_MUTATION_ACTOR },
        repository: { nameWithOwner: REPOSITORY, ruleset: {
          id: 'RRS_native_ruleset', databaseId: RULESET_ID,
          name: 'Main Branch Protection', enforcement: 'ACTIVE',
          updatedAt: '2026-10-04T13:22:46Z',
          source: { __typename: 'Repository', nameWithOwner: REPOSITORY },
          target: 'BRANCH', conditions: {
            refName: structuredClone(VALID_RULESET.conditions.ref_name),
            organizationProperty: null, repositoryId: null,
            repositoryName: null, repositoryProperty: null,
          },
          rules: { totalCount: 2, pageInfo: {
            hasNextPage: false, hasPreviousPage: false,
          }, nodes: [
            { type: 'REQUIRED_STATUS_CHECKS', parameters: {
              __typename: 'RequiredStatusChecksParameters',
              strictRequiredStatusChecksPolicy: false,
              requiredStatusChecks: VALID_RULESET.rules[0].parameters.required_status_checks
                .map(check => ({ ...check, integrationId: null })),
            } },
            { type: 'MERGE_QUEUE', parameters: {
              __typename: 'MergeQueueParameters',
              checkResponseTimeoutMinutes: 30, groupingStrategy: 'HEADGREEN',
              maxEntriesToBuild: 4, maxEntriesToMerge: 10, mergeMethod: 'SQUASH',
              minEntriesToMerge: 1, minEntriesToMergeWaitMinutes: 0,
            } },
          ] },
          bypassActors: { totalCount: 0, pageInfo: {
            hasNextPage: false, hasPreviousPage: false,
          } },
        } },
      } },
    };
  }
  function aggregateInput(proof = aggregateProof(), ruleset = aggregateRuleset()) {
    return {
      ruleset, repository: VALID_REPOSITORY, repositorySlug: REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
      bypassActorAggregate: proof,
    };
  }
  it.each([
    ['2026-10-04T06:22:46.241-07:00', '2026-10-04T13:22:46.241Z'],
    ['2026-10-04T18:52:46.241+05:30', '2026-10-04T13:22:46.241Z'],
    ['2026-10-04T06:22:46.241123-07:00', '2026-10-04T13:22:46.241123Z'],
    ['2026-10-04T13:22:46.2410+00:00', '2026-10-04T13:22:46.241Z'],
  ])('accepts exact version timestamps with equivalent representations (%s)', (rest, graphql) => {
    const input = aggregateInput();
    input.bypassActorAggregate.schema = 'jovie-native-bypass-aggregate/v1';
    input.ruleset.updated_at = rest;
    input.bypassActorAggregate.response.data.repository.ruleset.updatedAt = graphql;
    const original = structuredClone(input);
    expect(validateNativePreflightEvidence(input).ok).toBe(true);
    expect(input).toEqual(original);
    expect(Object.hasOwn(input.ruleset, 'bypass_actors')).toBe(false);
  });
  it.each([
    ['2026-10-04T13:22:46.241001Z', '2026-10-04T13:22:46.241002Z'],
    ['2026-10-04T13:22:46.241Z', '2026-10-04T13:22:47.241Z'],
    ['2026-02-30T13:22:46Z', '2026-03-02T13:22:46Z'],
    ['2026-10-04T13:22:46', '2026-10-04T13:22:46Z'],
    ['2026-10-04T13:22:46.241+25:00', '2026-10-04T13:22:46.241Z'],
  ])('rejects inequivalent or invalid exact version timestamps before mutation (%s)', async (rest, graphql) => {
    const input = aggregateInput();
    input.ruleset.updated_at = rest;
    input.bypassActorAggregate.response.data.repository.ruleset.updatedAt = graphql;
    expect(validateNativePreflightEvidence(input).ok).toBe(false);
    const runner = createNativeRunner({
      ruleset: input.ruleset,
      bypassAggregatePayload: input.bypassActorAggregate.response,
      states: [prState()],
    });
    await expect(enroll(runner)).rejects.toMatchObject({ code: 'native_preflight_failed' });
    expect(invokedNativeMutation(runner)).toBe(false);
  });
  it('accepts bound aggregate zero without fabricating a REST actor list', () => {
    const input = aggregateInput();
    const original = structuredClone(input.ruleset);
    const result = validateNativePreflightEvidence(input);
    expect(result.ok).toBe(true);
    expect(result.evidence).toMatchObject({
      bypassActorsVisible: false,
      bypassActorEvidence: { kind: 'graphql-aggregate', totalCount: 0,
        actor: CANONICAL_NATIVE_MUTATION_ACTOR },
    });
    expect(input.ruleset).toEqual(original);
    expect(Object.hasOwn(input.ruleset, 'bypass_actors')).toBe(false);
  });
  it('proves policy and global zero together despite the captured timestamp precision difference', async () => {
    const input = aggregateInput();
    input.ruleset.updated_at = '2026-10-04T13:22:46.241Z';
    const original = structuredClone(input);
    const result = validateNativePreflightEvidence(input);
    expect(result.ok).toBe(true);
    expect(result.evidence.bypassActorEvidence).toMatchObject({
      binding: 'same-response-admission-policy',
      updatedAt: '2026-10-04T13:22:46.241Z',
      graphqlUpdatedAt: '2026-10-04T13:22:46Z',
    });
    expect(input).toEqual(original);
    const runner = createNativeRunner({ ruleset: input.ruleset,
      bypassAggregatePayload: input.bypassActorAggregate.response,
      states: [prState(), prState({ isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY })] });
    await expect(enroll(runner)).resolves.toMatchObject({ changed: true });
    expect(invokedEnrollment(runner)).toBe(true);
    input.bypassActorAggregate.schema = 'jovie-native-bypass-aggregate/v1';
    expect(validateNativePreflightEvidence(input).ok).toBe(false);
  });
  it.each([
    ['omitted policy', live => { delete live.rules; }],
    ['partial rules', live => { live.rules.pageInfo.hasNextPage = true; }],
    ['rule count mismatch', live => { live.rules.totalCount = 3; }],
    ['null rule', live => { live.rules.nodes[0] = null; }],
    ['duplicate critical rule', live => { live.rules.nodes.push(live.rules.nodes[0]); live.rules.totalCount++; }],
    ['different inventory', live => { live.rules.nodes.push({ type: 'DELETION' }); live.rules.totalCount++; }],
    ['different source', live => { live.source.nameWithOwner = 'another/repository'; }],
    ['different target', live => { live.target = 'TAG'; }],
    ['omitted condition', live => { delete live.conditions.repositoryId; }],
    ['additional condition', live => { live.conditions.repositoryName = {}; }],
    ['excluded ref', live => { live.conditions.refName.exclude.push('refs/heads/main'); }],
    ['different ref', live => { live.conditions.refName.include = ['refs/heads/other']; }],
    ['strict checks', live => { live.rules.nodes[0].parameters.strictRequiredStatusChecksPolicy = true; }],
    ['missing check', live => { live.rules.nodes[0].parameters.requiredStatusChecks.pop(); }],
    ['omitted integration field', live => { delete live.rules.nodes[0].parameters.requiredStatusChecks[0].integrationId; }],
    ['undefined integration field', live => { live.rules.nodes[0].parameters.requiredStatusChecks[0].integrationId = undefined; }],
    ['malformed integration', live => { live.rules.nodes[0].parameters.requiredStatusChecks[0].integrationId = '123'; }],
    ['different integration', live => { live.rules.nodes[0].parameters.requiredStatusChecks[0].integrationId = 123; }],
    ['seconds mistaken for minutes', live => { live.rules.nodes[1].parameters.checkResponseTimeoutMinutes = 3600; }],
    ['different grouping', live => { live.rules.nodes[1].parameters.groupingStrategy = 'ALLGREEN'; }],
    ['different build concurrency', live => { live.rules.nodes[1].parameters.maxEntriesToBuild = 3; }],
    ['different max group', live => { live.rules.nodes[1].parameters.maxEntriesToMerge = 2; }],
    ['different method', live => { live.rules.nodes[1].parameters.mergeMethod = 'MERGE'; }],
    ['different minimum group', live => { live.rules.nodes[1].parameters.minEntriesToMerge = 5; }],
    ['different minimum wait', live => { live.rules.nodes[1].parameters.minEntriesToMergeWaitMinutes = 10; }],
  ])('rejects incomplete or disagreeing same-response policy before mutation: %s', async (_, change) => {
    const input = aggregateInput();
    input.ruleset.updated_at = '2026-10-04T13:22:46.241Z';
    change(input.bypassActorAggregate.response.data.repository.ruleset);
    expect(validateNativePreflightEvidence(input).ok).toBe(false);
    const runner = createNativeRunner({ ruleset: input.ruleset,
      bypassAggregatePayload: input.bypassActorAggregate.response, states: [prState()] });
    await expect(enroll(runner)).rejects.toMatchObject({ code: 'native_preflight_failed' });
    expect(invokedNativeMutation(runner)).toBe(false);
  });
  it('does not overwrite invalid projected policy with valid external queue configuration', () => {
    const input = aggregateInput();
    input.liveQueueConfiguration = VALID_LIVE_QUEUE_CONFIGURATION;
    input.ruleset.rules[1].parameters.merge_method = 'MERGE';
    input.bypassActorAggregate.response.data.repository.ruleset.rules.nodes[1].parameters.mergeMethod = 'MERGE';
    expect(validateNativePreflightEvidence(input).ok).toBe(false);
  });
  it.each([null, '1', true, 1.5, -1, Number.MAX_SAFE_INTEGER + 1])(
    'rejects matching malformed pending cohort values before mutation: %s', async value => {
      for (const [field, restField] of [
        ['minEntriesToMerge', 'min_entries_to_merge'],
        ['minEntriesToMergeWaitMinutes', 'min_entries_to_merge_wait_minutes'],
      ]) {
        const input = aggregateInput();
        input.ruleset.rules[1].parameters[restField] = value;
        input.bypassActorAggregate.response.data.repository.ruleset.rules.nodes[1].parameters[field] = value;
        const runner = createNativeRunner({ ruleset: input.ruleset,
          bypassAggregatePayload: input.bypassActorAggregate.response, states: [prState()] });
        expect(validateNativePreflightEvidence(input).ok).toBe(false);
        await expect(enroll(runner)).rejects.toMatchObject({ code: 'native_preflight_failed' });
        expect(invokedNativeMutation(runner)).toBe(false);
      }
    }
  );
  it('retains the legacy exact-version proof without requiring v2 policy fields', () => {
    const input = aggregateInput();
    input.bypassActorAggregate.schema = 'jovie-native-bypass-aggregate/v1';
    const live = input.bypassActorAggregate.response.data.repository.ruleset;
    delete live.rules;
    delete live.conditions;
    delete live.source;
    delete live.target;
    expect(validateNativePreflightEvidence(input).ok).toBe(true);
  });
  it('acquires bound aggregate zero through the same preflight runner', async () => {
    const runner = createNativeRunner({
      ruleset: aggregateRuleset(), bypassAggregatePayload: aggregateProof().response,
    });
    await expect(preflightMergeQueue({ backend: 'native', runner })).resolves.toMatchObject({
      ready: true, bypassActorsVisible: false,
      bypassActorEvidence: { kind: 'graphql-aggregate', totalCount: 0 },
    });
    const call = runner.mock.calls.find(([args]) => queryText(args).includes('MergeQueueBypassActorAggregate'));
    expect(call[0]).toContain('rulesetId=10512119');
    expect(call[0][call[0].indexOf('rulesetId=10512119') - 1]).toBe('-F');
    expect(invokedNativeMutation(runner)).toBe(false);
  });
  it('enrolls an exact-head candidate with freshly bound aggregate zero', async () => {
    const runner = createNativeRunner({
      ruleset: aggregateRuleset(), bypassAggregatePayload: aggregateProof().response,
      states: [prState(), prState({ isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY })],
    });
    await expect(enroll(runner)).resolves.toMatchObject({
      changed: true, mutationActor: CANONICAL_NATIVE_MUTATION_ACTOR,
      state: { headRefOid: HEAD, isInMergeQueue: true },
    });
    expect(invokedEnrollment(runner)).toBe(true);
  });
  it('rejects an aggregate that expires during candidate reads before mutation', async () => {
    const realNow = Date.now.bind(Date);
    const clock = vi.spyOn(Date, 'now');
    const base = createNativeRunner({
      ruleset: aggregateRuleset(), bypassAggregatePayload: aggregateProof().response,
      states: [prState()],
    });
    const runner = vi.fn(async args => {
      const result = await base(args);
      if (queryText(args).includes('MergeQueueEjectionHistory')) {
        clock.mockReturnValue(realNow() + 61_000);
      }
      return result;
    });
    try {
      await expect(enroll(runner)).rejects.toMatchObject({ code: 'native_preflight_failed' });
      expect(invokedNativeMutation(runner)).toBe(false);
      expect(base.mock.calls.some(([args]) => queryText(args).includes('MergeQueueEjectionHistory'))).toBe(true);
    } finally { clock.mockRestore(); }
  });
  it('preserves aggregate transport denial without an alternate reader or legacy opt-in fallback', async () => {
    const base = createNativeRunner({ ruleset: aggregateRuleset(), states: [prState()] });
    const runner = vi.fn(async args => queryText(args).includes('MergeQueueBypassActorAggregate')
      ? { code: 1, stdout: '', stderr: 'Resource not accessible by integration' }
      : base(args));
    await expect(enroll(runner, { allowUnavailableBypassActors: true })).rejects.toMatchObject({ code: 'gh_command_failed' });
    expect(invokedNativeMutation(runner)).toBe(false);
    expect(runner.mock.calls.filter(([args]) => queryText(args).includes('MergeQueueBypassActorAggregate'))).toHaveLength(1);
  });
  it.each([undefined, null, '0', -1, 0.5, 1])('rejects invalid aggregate count %s before mutation', async count => {
    const proof = aggregateProof();
    Object.assign(proof.response.data.repository.ruleset.bypassActors, {
      totalCount: count,
    });
    expect(validateNativePreflightEvidence(aggregateInput(proof)).ok).toBe(false);
    const runner = createNativeRunner({
      ruleset: aggregateRuleset(), bypassAggregatePayload: proof.response,
      states: [prState()],
    });
    await expect(enroll(runner)).rejects.toMatchObject({ code: 'native_preflight_failed' });
    expect(invokedNativeMutation(runner)).toBe(false);
  });
  it.each([
    ['wrong actor', p => { p.response.data.viewer.login = 'other[bot]'; }],
    ['wrong repository', p => { p.response.data.repository.nameWithOwner = 'Other/Jovie'; }],
    ['wrong ruleset', p => { p.response.data.repository.ruleset.databaseId = 1; }],
    ['wrong node', p => { p.response.data.repository.ruleset.id = 'other'; }],
    ['wrong name', p => { p.response.data.repository.ruleset.name = 'other'; }],
    ['inactive', p => { p.response.data.repository.ruleset.enforcement = 'DISABLED'; }],
    ['changed version', p => { p.response.data.repository.ruleset.updatedAt = '2026-10-05T00:00:00Z'; }],
    ['partial repository', p => { p.response.data.repository = null; }],
    ['partial viewer', p => { delete p.response.data.viewer; }],
    ['partial ruleset', p => { p.response.data.repository.ruleset = null; }],
    ['partial connection', p => { p.response.data.repository.ruleset.bypassActors = null; }],
    ['partial page', p => { delete p.response.data.repository.ruleset.bypassActors.pageInfo; }],
    ['more pages', p => { p.response.data.repository.ruleset.bypassActors.pageInfo.hasNextPage = true; }],
    ['previous pages', p => { p.response.data.repository.ruleset.bypassActors.pageInfo.hasPreviousPage = true; }],
    ['nonnumeric page', p => { p.response.data.repository.ruleset.bypassActors.pageInfo.hasNextPage = 'false'; }],
    ['GraphQL error', p => { p.response.errors = [{ message: 'denied' }]; }],
    ['malformed errors', p => { p.response.errors = {}; }],
    ['partial data', p => { delete p.response.data; }],
  ])('rejects %s even alongside otherwise complete zero evidence', async (_name, corrupt) => {
    const proof = aggregateProof(); corrupt(proof);
    expect(validateNativePreflightEvidence(aggregateInput(proof)).ok).toBe(false);
    const runner = createNativeRunner({
      ruleset: aggregateRuleset(), bypassAggregatePayload: proof.response,
      states: [prState()],
    });
    await expect(enroll(runner)).rejects.toBeDefined();
    expect(invokedNativeMutation(runner)).toBe(false);
  });
  it.each(['wrong-schema', 'stale', 'future', 'missing-time', 'invalid-time'])('rejects %s aggregate provenance', kind => {
    const proof = aggregateProof();
    if (kind === 'wrong-schema') proof.schema = 'other';
    if (kind === 'stale') proof.observedAt = new Date(Date.now() - 60_001).toISOString();
    if (kind === 'future') proof.observedAt = new Date(Date.now() + 60_000).toISOString();
    if (kind === 'missing-time') delete proof.observedAt;
    if (kind === 'invalid-time') proof.observedAt = 'invalid';
    expect(validateNativePreflightEvidence(aggregateInput(proof)).ok).toBe(false);
  });
  it.each(['node_id', 'updated_at', 'source', 'source_type', 'name'])('rejects missing REST %s identity binding', field => {
    const ruleset = aggregateRuleset(); delete ruleset[field];
    expect(validateNativePreflightEvidence(aggregateInput(aggregateProof(), ruleset)).ok).toBe(false);
  });
  it.each([null, {}, [{ actor_id: 1 }], undefined])('rejects a present malformed or nonempty REST field despite aggregate zero', bypass_actors => {
    const ruleset = { ...aggregateRuleset(), bypass_actors };
    expect(validateNativePreflightEvidence(aggregateInput(aggregateProof(), ruleset)).ok).toBe(false);
  });
  it('rejects contradictory aggregate evidence beside a visible empty REST list', () => {
    const proof = aggregateProof(); proof.response.data.repository.ruleset.bypassActors.totalCount = 1;
    expect(validateNativePreflightEvidence(aggregateInput(proof, { ...aggregateRuleset(), bypass_actors: [] })).ok).toBe(false);
  });
  it('preserves required checks and branch security with aggregate zero', () => {
    const ruleset = aggregateRuleset();
    ruleset.rules = ruleset.rules.filter(rule => rule.type !== 'required_status_checks');
    expect(validateNativePreflightEvidence(aggregateInput(aggregateProof(), ruleset)).ok).toBe(false);
    const wrongBranch = aggregateRuleset(); wrongBranch.conditions.ref_name.include = ['refs/heads/other'];
    expect(validateNativePreflightEvidence(aggregateInput(aggregateProof(), wrongBranch)).ok).toBe(false);
  });
  it('accepts an exact ref with no classic branch-protection rule', () => {
    const result = validateNativePreflightEvidence({
      ruleset: VALID_RULESET,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
    });
    expect(result.ok).toBe(true);
    expect(result.evidence.bypassActorsVisible).toBe(true);
    expect(result.policyReadback).toMatchObject({
      schema: 'jovie-native-queue-policy-readback/v1',
      matched: true,
      drift: [],
    });
  });
  it('fails closed on a waited multi-entry cohort policy', () => {
    const retiredCohort = {
      ...VALID_RULESET,
      rules: VALID_RULESET.rules.map(rule =>
        rule.type === 'merge_queue'
          ? {
              ...rule,
              parameters: {
                ...rule.parameters,
                max_entries_to_merge: 4,
                min_entries_to_merge: 4,
                min_entries_to_merge_wait_minutes: 10,
              },
            }
          : rule
      ),
    };
    const result = validateNativePreflightEvidence({
      ruleset: retiredCohort,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
    });
    expect(result.ok).toBe(false);
    expect(result.policyReadback).toMatchObject({
      matched: false,
      drift: [
        'max_entries_to_merge',
        'min_entries_to_merge',
        'min_entries_to_merge_wait_minutes',
      ],
    });
    expect(result.errors.join('\n')).toContain('max_entries_to_merge');
    expect(result.evidence).not.toHaveProperty('classicPushAllowanceCount');
    expect(result.evidence).not.toHaveProperty('classicPushAllowanceActors');
  });
  it.each([
    1, 2, 3, 4,
  ])('allows supported build count %s during rollout and rollback with truthful readback', buildCount => {
    const result = validateNativePreflightEvidence({
      ruleset: VALID_RULESET,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
      liveQueueConfiguration: {
        ...VALID_LIVE_QUEUE_CONFIGURATION,
        maximumEntriesToBuild: buildCount,
      },
    });
    expect(result.ok).toBe(true);
    expect(result.policyReadback.observed.max_entries_to_build).toBe(
      buildCount
    );
    expect(result.policyReadback.matched).toBe(buildCount === 4);
    expect(result.policyReadback.drift).toEqual(
      buildCount === 4 ? [] : ['max_entries_to_build']
    );
  });
  it.each([
    0,
    11,
    100,
    -1,
    1.5,
    '2',
    null,
    undefined,
    true,
  ])('rejects unqualified or malformed build count %s', buildCount => {
    const ruleset = {
      ...VALID_RULESET,
      rules: VALID_RULESET.rules.map(rule =>
        rule.type === 'merge_queue'
          ? {
              ...rule,
              parameters: {
                ...rule.parameters,
                max_entries_to_build: buildCount,
              },
            }
          : rule
      ),
    };
    const result = validateNativePreflightEvidence({
      ruleset,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toContain('max_entries_to_build');
  });
  it.each([
    ['check_response_timeout_minutes', 21],
    ['grouping_strategy', 'ALLGREEN'],
    ['max_entries_to_merge', 6],
  ])('still rejects %s drift while using rollback build concurrency', (field, value) => {
    const result = validateNativePreflightEvidence({
      ruleset: {
        ...VALID_RULESET,
        rules: VALID_RULESET.rules.map(rule =>
          rule.type === 'merge_queue'
            ? {
                ...rule,
                parameters: {
                  ...rule.parameters,
                  max_entries_to_build: 1,
                  [field]: value,
                },
              }
            : rule
        ),
      },
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join('\n')).toContain(field);
  });
  it('does not fail enroll preflight when GraphQL live max_entries_to_build matches the lock', () => {
    const staleRest = {
      ...VALID_RULESET,
      rules: VALID_RULESET.rules.map(rule =>
        rule.type === 'merge_queue'
          ? {
              ...rule,
              parameters: {
                ...rule.parameters,
                max_entries_to_build: 12,
              },
            }
          : rule
      ),
    };
    const restOnly = validateNativePreflightEvidence({
      ruleset: staleRest,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
    });
    expect(restOnly.ok).toBe(false);
    expect(restOnly.policyReadback.drift).toContain('max_entries_to_build');
    const liveGraphql = validateNativePreflightEvidence({
      ruleset: staleRest,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
      liveQueueConfiguration: VALID_LIVE_QUEUE_CONFIGURATION,
    });
    expect(liveGraphql.ok).toBe(true);
    expect(liveGraphql.policyReadback).toMatchObject({
      matched: true,
      drift: [],
      observed: { max_entries_to_build: 4 },
    });
  });
  it('reads GraphQL mergeQueue.configuration during live preflight', async () => {
    const runner = createNativeRunner();
    const result = await preflightMergeQueue({
      repository: REPOSITORY,
      runner,
    });
    expect(result).toMatchObject({ ready: true });
    expect(result.policyReadback).toMatchObject({
      matched: true,
      observed: { max_entries_to_build: 4 },
    });
    const liveConfigCall = runner.mock.calls.find(([args]) =>
      queryText(args).includes('MergeQueueLiveConfiguration')
    )?.[0];
    expect(liveConfigCall).toEqual(
      expect.arrayContaining(['-f', 'branch=main'])
    );
    expect(queryText(liveConfigCall)).toContain('maximumEntriesToBuild');
  });

  it('accepts the exact previous 60-minute timeout for rollback', () => {
    const liveUntilCutover = {
      ...VALID_RULESET,
      rules: VALID_RULESET.rules.map(rule =>
        rule.type === 'merge_queue'
          ? {
              ...rule,
              parameters: {
                ...rule.parameters,
                min_entries_to_merge: 1,
                min_entries_to_merge_wait_minutes: 0,
              },
            }
          : rule
      ),
    };
    const falseDrift = validateNativePreflightEvidence({
      ruleset: liveUntilCutover,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
      liveQueueConfiguration: {
        ...VALID_LIVE_QUEUE_CONFIGURATION,
        checkResponseTimeout: 3600,
        minimumEntriesToMerge: 1,
        minimumEntriesToMergeWaitTime: 0,
      },
    });
    expect(falseDrift.ok).toBe(true);
    expect(
      falseDrift.policyReadback.observed.check_response_timeout_minutes
    ).toBe(60);
    expect(falseDrift.policyReadback.drift).toEqual([
      'check_response_timeout_minutes',
    ]);
    expect(
      falseDrift.errors.some(error =>
        error.includes('check_response_timeout_minutes')
      )
    ).toBe(false);
    const actualTimeoutDrift = validateNativePreflightEvidence({
      ruleset: liveUntilCutover,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
      liveQueueConfiguration: {
        ...VALID_LIVE_QUEUE_CONFIGURATION,
        checkResponseTimeout: 2400,
        minimumEntriesToMerge: 1,
        minimumEntriesToMergeWaitTime: 0,
      },
    });
    expect(actualTimeoutDrift.ok).toBe(false);
    expect(actualTimeoutDrift.errors).toContain(
      'merge_queue check_response_timeout_minutes must be 30'
    );
    expect(actualTimeoutDrift.errors).toContain(
      'native queue policy readback drifted: check_response_timeout_minutes'
    );
  });

  it('reads live GraphQL checkResponseTimeout seconds as 20 minutes', async () => {
    const runner = createNativeRunner({
      liveQueueConfiguration: {
        ...VALID_LIVE_QUEUE_CONFIGURATION,
        checkResponseTimeout: 1200,
      },
    });
    await expect(
      preflightMergeQueue({
        repository: REPOSITORY,
        runner,
      })
    ).resolves.toMatchObject({
      ready: true,
      policyReadback: {
        observed: { check_response_timeout_minutes: 20 },
      },
    });
  });

  it('prefers GraphQL maximumEntriesToBuild over stale REST max_entries_to_build', async () => {
    const staleRest = {
      ...VALID_RULESET,
      rules: VALID_RULESET.rules.map(rule =>
        rule.type === 'merge_queue'
          ? {
              ...rule,
              parameters: {
                ...rule.parameters,
                max_entries_to_build: 12,
              },
            }
          : rule
      ),
    };
    const runner = createNativeRunner({ ruleset: staleRest });
    await expect(
      preflightMergeQueue({
        repository: REPOSITORY,
        runner,
      })
    ).resolves.toMatchObject({
      ready: true,
      policyReadback: {
        matched: true,
        observed: { max_entries_to_build: 4 },
      },
    });
  });

  it.each([
    ['an unrestricted classic rule', { id: 'BPR_unrestricted' }],
    [
      'a classic rule with legacy push allowances',
      {
        id: 'BPR_restricted',
        pushAllowances: { totalCount: 0, nodes: [] },
      },
    ],
  ])('rejects %s as a dual control plane', (_label, branchProtectionRule) => {
    const result = validateNativePreflightEvidence({
      ruleset: VALID_RULESET,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: {
        name: 'main',
        branchProtectionRule,
      },
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(
      expect.stringContaining(`found rule ${branchProtectionRule.id}`)
    );
    expect(result.errors).toContainEqual(
      expect.stringContaining('dual control planes')
    );
  });

  it.each([
    ['missing ref evidence', undefined],
    ['null ref evidence', null],
    ['malformed ref evidence', []],
    ['missing ref name', { branchProtectionRule: null }],
    ['wrong ref name', { name: 'develop', branchProtectionRule: null }],
    ['missing branchProtectionRule', { name: 'main' }],
    ['classic rule without an id', { name: 'main', branchProtectionRule: {} }],
    [
      'classic rule with a malformed id',
      { name: 'main', branchProtectionRule: { id: 123 } },
    ],
    ['malformed classic rule', { name: 'main', branchProtectionRule: 'BPR' }],
  ])('fails closed on %s', (_label, branchProtectionRef) => {
    const result = validateNativePreflightEvidence({
      ruleset: VALID_RULESET,
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef,
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(
      expect.stringContaining('classic branch protection')
    );
  });

  it('queries only the exact ref and non-sensitive classic-rule identity', async () => {
    const runner = createNativeRunner();
    const result = await preflightMergeQueue({
      backend: 'native',
      repository: REPOSITORY,
      runner,
    });
    expect(result).toMatchObject({ ready: true });
    expect(result.policyReadback).toMatchObject({
      schema: 'jovie-native-queue-policy-readback/v1',
      matched: true,
    });
    expect(result).not.toHaveProperty('classicPushAllowanceCount');
    expect(result).not.toHaveProperty('classicPushAllowanceActors');
    const protectionCall = runner.mock.calls.find(([args]) =>
      queryText(args).includes('MergeQueueBranchProtection')
    )?.[0];
    expect(protectionCall).toEqual(
      expect.arrayContaining(['-f', 'refName=refs/heads/main'])
    );
    expect(queryText(protectionCall)).toContain(
      'ref(qualifiedName:$refName){name branchProtectionRule{id}}'
    );
    expect(queryText(protectionCall)).not.toContain('pushAllowances');
  });

  it.each([
    undefined,
    {},
  ])('fails closed when bypass_actors is missing or malformed', bypass_actors => {
    const result = validateNativePreflightEvidence({
      ruleset: { ...structuredClone(VALID_RULESET), bypass_actors },
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
    });
    expect(result.errors).toContain('ruleset bypass_actors must be an array');
  });

  it('does not let the retired controller opt-in replace zero-bypass proof', () => {
    const result = validateNativePreflightEvidence({
      ruleset: { ...structuredClone(VALID_RULESET), bypass_actors: undefined },
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
      allowUnavailableBypassActors: true,
    });
    expect(result.ok).toBe(false);
    expect(result.evidence.bypassActorsVisible).toBe(false);
  });

  it.each([
    null,
    {},
  ])('rejects a visible malformed bypass_actors value in controller mode', bypass_actors => {
    const result = validateNativePreflightEvidence({
      ruleset: { ...structuredClone(VALID_RULESET), bypass_actors },
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
      allowUnavailableBypassActors: true,
    });
    expect(result.errors).toContain('ruleset bypass_actors must be an array');
  });

  it.each([
    158384, 2934433,
  ])('rejects non-empty bypass_actors including actor %s', actor_id => {
    const result = validateNativePreflightEvidence({
      ruleset: {
        ...structuredClone(VALID_RULESET),
        bypass_actors: [{ actor_id, actor_type: 'Integration' }],
      },
      repository: VALID_REPOSITORY,
      workflowYaml: VALID_WORKFLOW,
      branchProtectionRef: VALID_BRANCH_PROTECTION_REF,
      allowUnavailableBypassActors: true,
    });
    expect(result.errors).toContain(
      'ruleset bypass_actors must be empty before native enrollment'
    );
  });

  it('keeps direct and legacy controller preflight strict without aggregate proof', async () => {
    const ruleset = structuredClone(VALID_RULESET);
    delete ruleset.bypass_actors;
    await expect(
      preflightMergeQueue({
        backend: 'native',
        repository: REPOSITORY,
        runner: createNativeRunner({ ruleset }),
      })
    ).rejects.toMatchObject({ code: 'native_preflight_failed' });
    await expect(
      preflightMergeQueue({
        backend: 'native',
        repository: REPOSITORY,
        runner: createNativeRunner({ ruleset }),
        allowUnavailableBypassActors: true,
      })
    ).rejects.toMatchObject({ code: 'native_preflight_failed' });
  });

  it('does not trust retired CLI authorization for bypass visibility or mutation', async () => {
    const ruleset = structuredClone(VALID_RULESET);
    delete ruleset.bypass_actors;
    await expect(
      runCli(['preflight'], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
          MERGE_QUEUE_NATIVE_AUTHORIZATION: 'test-fixture',
        },
        runner: createNativeRunner({ ruleset }),
        write: vi.fn(),
      })
    ).rejects.toMatchObject({ code: 'native_preflight_failed' });
    await expect(
      runCli(['preflight'], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
          MERGE_QUEUE_NATIVE_AUTHORIZATION: 'merge-queue-autoenroll',
        },
        runner: createNativeRunner({ ruleset }),
        write: vi.fn(),
      })
    ).rejects.toMatchObject({ code: 'native_preflight_failed' });
    const retiredRunner = vi.fn();
    for (const args of [
      ['enroll', '14359', HEAD],
      ['dequeue', '14359'],
      ['dequeue-ineligible', '14359', HEAD],
    ]) {
      await expect(
        runCli(args, {
          env: {
            MERGE_QUEUE_BACKEND: 'native',
            GITHUB_REPOSITORY: REPOSITORY,
            MERGE_QUEUE_NATIVE_AUTHORIZATION: 'merge-queue-autoenroll',
            GH_MUTATION_TOKEN: 'writer-token-fixture',
          },
          runner: retiredRunner,
          write: vi.fn(),
        })
      ).rejects.toMatchObject({ code: 'native_mutation_unauthorized' });
    }
    expect(retiredRunner).not.toHaveBeenCalled();
  });

  it('reports every unsafe activation condition instead of partially enabling native mode', () => {
    const invalidRuleset = structuredClone(VALID_RULESET);
    invalidRuleset.enforcement = 'evaluate';
    invalidRuleset.bypass_actors.push({
      actor_id: 158384,
      actor_type: 'Integration',
    });
    invalidRuleset.rules = invalidRuleset.rules.filter(
      rule => rule.type !== 'merge_queue'
    );
    invalidRuleset.rules[0].parameters.required_status_checks = [
      { context: 'PR Ready' },
    ];
    const result = validateNativePreflightEvidence({
      ruleset: invalidRuleset,
      repository: { ...VALID_REPOSITORY, allow_auto_merge: false },
      workflowYaml: 'name: CI\non:\n  pull_request:\n',
      rulesetId: String(RULESET_ID),
      baseBranch: 'main',
    });
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        'ruleset enforcement must be active',
        'ruleset must contain an active merge_queue rule',
        'ruleset is missing required checks: Migration Guard, Fork PR Gate, PR Size Guard, check-vercel-function-size, Company guards',
        'ruleset bypass_actors must be empty before native enrollment',
        'repository auto-merge must be enabled',
        'CI workflow must handle merge_group checks_requested',
      ])
    );
  });
});

describe('native mutation actor boundary', () => {
  it('refuses native enrollment for agent PRs without exact-head Capy review', async () => {
    const runner = createNativeRunner({
      states: [
        prState({
          headRefName: 'cursor/capy-enqueue-hold-fc74',
          body: 'Builder-family: cursor\nBuilder-session: bc-48672e13-51b3-520a-b9cb-a0697171fc74\n',
        }),
      ],
    });
    await expect(enroll(runner)).rejects.toMatchObject({
      code: 'cross_family_hold',
      message: expect.stringContaining('no-valid-cross-family-review'),
    });
    expect(invokedNativeMutation(runner)).toBe(false);
  });

  it('skips Capy lane admission for controller-repair-only native enrollment', async () => {
    const readRunner = createNativeRunner({
      states: [
        prState({ headRefName: 'codex/controller-repair', body: '' }),
        prState({
          headRefName: 'codex/controller-repair',
          isInMergeQueue: true,
          mergeQueueEntry: QUEUE_ENTRY,
        }),
      ],
    });
    const mutationRunner = createNativeRunner();
    const previous = process.env.MERGE_QUEUE_ENROLL_SKIP_CROSS_FAMILY_LANE;
    process.env.MERGE_QUEUE_ENROLL_SKIP_CROSS_FAMILY_LANE =
      'controller-repair-only';
    try {
      await expect(
        enrollPullRequest(
          nativeOptions(readRunner, {
            expectedHeadOid: HEAD,
            mutationRunner,
          })
        )
      ).resolves.toMatchObject({ changed: true });
    } finally {
      if (previous === undefined) {
        delete process.env.MERGE_QUEUE_ENROLL_SKIP_CROSS_FAMILY_LANE;
      } else {
        process.env.MERGE_QUEUE_ENROLL_SKIP_CROSS_FAMILY_LANE = previous;
      }
    }
  });

  it('reserves the App runner for actor proof and GraphQL mutations', async () => {
    const readRunner = createNativeRunner({
      states: [
        prState(),
        prState({
          isInMergeQueue: true,
          mergeQueueEntry: QUEUE_ENTRY,
        }),
      ],
    });
    const mutationRunner = createNativeRunner();
    await expect(
      enrollPullRequest(
        nativeOptions(readRunner, {
          expectedHeadOid: HEAD,
          mutationRunner,
        })
      )
    ).resolves.toMatchObject({ changed: true });
    expect(invokedMutationActorCheck(readRunner)).toBe(false);
    expect(invokedNativeMutation(readRunner)).toBe(false);
    expect(invokedMutationActorCheck(mutationRunner)).toBe(true);
    expect(invokedEnrollment(mutationRunner)).toBe(true);
    expect(
      mutationRunner.mock.calls.every(([args]) => {
        const query = queryText(args);
        return (
          query.includes('MergeQueueNativeMutationActor') ||
          query.includes('enablePullRequestAutoMerge')
        );
      })
    ).toBe(true);
  });

  it('keeps dequeue reads on the workflow runner and mutations on the App runner', async () => {
    const queued = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
      autoMergeRequest: AUTO_MERGE,
    });
    const autoMergeOnly = prState({
      autoMergeRequest: AUTO_MERGE,
    });
    const readRunner = createNativeRunner({
      states: [queued, autoMergeOnly, prState()],
    });
    const mutationRunner = createNativeRunner();
    await expect(
      dequeuePullRequest(
        nativeOptions(readRunner, {
          mutationRunner,
        })
      )
    ).resolves.toMatchObject({ changed: true });
    expect(invokedMutationActorCheck(readRunner)).toBe(false);
    expect(invokedNativeMutation(readRunner)).toBe(false);
    expect(invokedMutationActorCheck(mutationRunner)).toBe(true);
    expect(invokedNativeMutation(mutationRunner)).toBe(true);
    expect(
      mutationRunner.mock.calls.every(([args]) => {
        const query = queryText(args);
        return (
          query.includes('MergeQueueNativeMutationActor') ||
          query.includes('dequeuePullRequest') ||
          query.includes('disablePullRequestAutoMerge')
        );
      })
    ).toBe(true);
  });

  it('rejects an authorized CLI intent when GitHub identifies the Tim user', async () => {
    const runner = createNativeRunner({
      viewerPayload: { data: { viewer: { login: 'itstimwhite' } } },
    });
    await expect(
      runCli(['enroll', '14359', HEAD], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
          MERGE_QUEUE_NATIVE_AUTHORIZATION: 'test-fixture',
        },
        runner,
        write: vi.fn(),
      })
    ).rejects.toMatchObject({
      code: 'native_mutation_actor_unauthorized',
      details: {
        expectedActor: CANONICAL_NATIVE_MUTATION_ACTOR,
        observedActor: 'itstimwhite',
      },
    });
    expect(runner.mock.calls).toHaveLength(1);
    expect(invokedMutationActorCheck(runner)).toBe(true);
    expect(invokedNativeMutation(runner)).toBe(false);
  });

  it.each([
    ['enroll', runner => enroll(runner)],
    ['dequeue', runner => dequeue(runner)],
  ])('protects direct %s imports from bypassing actor identity', async (_name, invoke) => {
    const runner = createNativeRunner({
      viewerPayload: { data: { viewer: { login: 'itstimwhite' } } },
    });
    await expect(invoke(runner)).rejects.toMatchObject({
      code: 'native_mutation_actor_unauthorized',
    });
    expect(runner.mock.calls).toHaveLength(1);
    expect(invokedNativeMutation(runner)).toBe(false);
  });

  it.each([
    [
      'missing viewer',
      { data: { viewer: null } },
      'native_mutation_actor_unauthorized',
    ],
    [
      'malformed login',
      { data: { viewer: { login: 42 } } },
      'native_mutation_actor_unauthorized',
    ],
    [
      'GraphQL error',
      { errors: [{ message: 'viewer unavailable' }] },
      'github_graphql_error',
    ],
  ])('fails closed on %s evidence', async (_name, viewerPayload, code) => {
    const runner = createNativeRunner({ viewerPayload });
    await expect(enroll(runner)).rejects.toMatchObject({ code });
    expect(invokedNativeMutation(runner)).toBe(false);
  });

  it('keeps preflight and state listing read-only for noncanonical actors', async () => {
    const viewerPayload = { data: { viewer: { login: 'itstimwhite' } } };
    const preflightRunner = createNativeRunner({ viewerPayload });
    const listRunner = createNativeRunner({
      viewerPayload,
      states: [prState({ number: 99 })],
    });
    await expect(
      preflightMergeQueue({
        repository: REPOSITORY,
        runner: preflightRunner,
      })
    ).resolves.toMatchObject({ ready: true });
    await expect(
      listPullRequestQueueStates(nativeOptions(listRunner))
    ).resolves.toMatchObject({ 99: { backend: 'native' } });
    expect(invokedMutationActorCheck(preflightRunner)).toBe(false);
    expect(invokedMutationActorCheck(listRunner)).toBe(false);
  });
});

function ghTransportFixtureError(error, stderr, environment, phases = {}) {
  let safeStderr = String(stderr ?? '');
  // Never print inherited credentials, the command/argv, or process.env.
  const secrets = Object.entries(environment)
    .filter(
      ([key, value]) =>
        /token|secret|password|credential|api.?key/i.test(key) && value
    )
    .map(([, value]) => String(value))
    .sort((a, b) => b.length - a.length);
  for (const secret of secrets)
    safeStderr = safeStderr.split(secret).join('[redacted]');
  return new Error(
    `gh HTTP transport fixture failed: ${JSON.stringify({
      code: error.code ?? null,
      killed: error.killed === true,
      signal: error.signal ?? null,
      stderr: safeStderr.slice(0, 1500),
      // Whitelist numeric lifecycle evidence only; never include response
      // bodies, command arguments, process objects, or ambient environment.
      phases: Object.fromEntries(
        [
          'elapsedMs',
          'spawnMs',
          'requestMs',
          'requestEndMs',
          'responseFinishMs',
          'exitMs',
          'stdoutBytes',
          'eventLoopDelayMaxMs',
        ].flatMap(key =>
          Number.isFinite(phases[key]) && phases[key] >= 0
            ? [[key, Math.round(phases[key])]]
            : []
        )
      ),
    })}`
  );
}

describe('canonical admission membership binding', () => {
  it('preserves process failure fields while redacting and bounding gh fixture stderr', () => {
    const environment = {
      GH_TOKEN: 'fixture-gh-token',
      GITHUB_TOKEN: 'inherited-github-token',
      OTHER_SECRET: 'other-private-value',
    };
    const error = ghTransportFixtureError(
      { code: 'ETIMEDOUT', killed: true, signal: 'SIGTERM' },
      `failed ${Object.values(environment).join(' ')} ${'x'.repeat(2000)}`,
      environment
    );
    expect(error.message).toContain('ETIMEDOUT');
    expect(error.message).toContain('"killed":true');
    expect(error.message).toContain('SIGTERM');
    expect(error.message).toContain('[redacted]');
    for (const secret of Object.values(environment)) {
      expect(error.message).not.toContain(secret);
    }
    expect(error.message.length).toBeLessThan(1800);
    expect(ghTransportFixtureError({ code: 1 }, '', {}).message).toContain(
      '"code":1,"killed":false,"signal":null'
    );
  });
  it('distinguishes pre-request and post-response timeouts without leaking extra phase data', () => {
    const error = { code: null, killed: true, signal: 'SIGTERM' };
    const beforeRequest = ghTransportFixtureError(
      error,
      '',
      {},
      {
        elapsedMs: 3001,
        spawnMs: 1,
        eventLoopDelayMaxMs: 2998,
        requestMs: NaN,
        body: 'private-body',
        token: 'private-token',
      }
    );
    const afterResponse = ghTransportFixtureError(
      error,
      '',
      {},
      {
        elapsedMs: 3002,
        spawnMs: 1,
        requestMs: 15,
        requestEndMs: 16,
        responseFinishMs: 17,
        stdoutBytes: 500,
        eventLoopDelayMaxMs: 20,
        exitMs: -1,
      }
    );
    expect(beforeRequest.message).toContain('"spawnMs":1');
    expect(beforeRequest.message).toContain('"eventLoopDelayMaxMs":2998');
    expect(beforeRequest.message).not.toMatch(
      /requestMs|private-body|private-token/
    );
    expect(afterResponse.message).toContain('"responseFinishMs":17');
    expect(afterResponse.message).toContain('"stdoutBytes":500');
    expect(afterResponse.message).not.toContain('exitMs');
  });
  it('encodes the GraphQL Int through the real gh HTTP transport', { timeout: 30000 }, async () => {
    const config = mkdtempSync(join(tmpdir(), 'membership-gh-'));
    const started = performance.now();
    const phases = {};
    const mark = name => {
      phases[name] = performance.now() - started;
    };
    const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
    eventLoopDelay.enable();
    /** @type {Array<Record<string, unknown>>} */
    const received = [];
    const server = createServer((request, response) => {
      mark('requestMs');
      response.once('finish', () => mark('responseFinishMs'));
      let body = '';
      request.on('data', chunk => {
        body += chunk;
      });
      request.on('end', () => {
        mark('requestEndMs');
        const payload = JSON.parse(body);
        received.push(payload);
        const valid = typeof payload.number === 'number';
        response.writeHead(valid ? 200 : 400, {
          'Content-Type': 'application/json',
        });
        response.end(
          JSON.stringify(
            valid
              ? canonicalMembership(
                  prState({
                    isInMergeQueue: true,
                    mergeQueueEntry: QUEUE_ENTRY,
                  })
                )
              : { errors: [{ message: 'Variable $number must be Int' }] }
          )
        );
      });
    });
    await new Promise(resolve =>
      server.listen(0, '127.0.0.1', () => resolve(undefined))
    );
    try {
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Missing test port');
      const result = await proveCanonicalMembership({
        ...nativeOptions(
          args =>
            new Promise((resolve, reject) => {
              // Only redirect the endpoint. gh itself converts the production
              // argument flags to JSON; no live account or GitHub request is involved.
              const environment = {
                ...process.env,
                GH_CONFIG_DIR: config,
                GH_TOKEN: 'fixture',
                GH_ENTERPRISE_TOKEN: 'fixture',
              };
              const child = execFile(
                'gh',
                [
                  'api',
                  `http://127.0.0.1:${address.port}/graphql`,
                  ...args.slice(2),
                ],
                {
                  env: environment,
                  timeout: 20000,
                },
                (error, stdout, stderr) => {
                  if (error) {
                    mark('elapsedMs');
                    reject(
                      ghTransportFixtureError(error, stderr, environment, {
                        ...phases,
                        stdoutBytes: Buffer.byteLength(stdout),
                        eventLoopDelayMaxMs: eventLoopDelay.max / 1e6,
                      })
                    );
                    return;
                  }
                  resolve({ code: 0, stdout, stderr });
                }
              );
              child.once('spawn', () => mark('spawnMs'));
              child.once('exit', () => mark('exitMs'));
            })
        ),
        expectedHeadOid: HEAD,
        expectedEntryId: ENTRY_ID,
      });
      expect(result.entryId).toBe(ENTRY_ID);
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({
        number: 14359,
        owner: 'JovieInc',
        name: 'Jovie',
      });
      expect(received[0].query).toContain('$number:Int!');
      for (const phase of [
        'spawnMs',
        'requestMs',
        'requestEndMs',
        'responseFinishMs',
        'exitMs',
      ]) {
        expect(Number.isFinite(phases[phase])).toBe(true);
      }
    } finally {
      eventLoopDelay.disable();
      await new Promise(resolve => server.close(resolve));
      rmSync(config, { recursive: true, force: true });
    }
  });
  it('does not prove or stamp new membership when receipt evidence is unavailable', () => {
    const source = readRepoFile('scripts/drain-pr-queue.sh');
    const start = source.indexOf('record_queue_reentry_receipt() {');
    const end = source.indexOf('\n}\n', start) + 2;
    const result = spawnSync('bash', ['-c', `${source.slice(start, end)}
canonical_admission_producer_is_active() { return 0; }
fleet_hold_target_url() { echo https://github.com/JovieInc/Jovie/actions/runs/1; }
queue_reentry_receipt_is_recoverable() { return 2; }
node() { echo UNEXPECTED_PROOF >&2; }
gh_mutate_retry() { echo UNEXPECTED_STATUS >&2; }
record_queue_reentry_receipt 14359 "$EXPECTED_HEAD" "$EXPECTED_ENTRY" "2026-07-15T00:00:00Z"
`], {
      encoding: 'utf8',
      env: { ...process.env, DRY_RUN: '0', DRAIN_PROMOTION_MODE: 'normal',
        FLEET_POLICY_MAIN_SHA: HEAD, EXPECTED_HEAD: HEAD, EXPECTED_ENTRY: ENTRY_ID },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain('UNEXPECTED_');
  });
  it.each([
    '2026-07-14T23:59:59Z',
    '2026-07-15T00:00:00Z',
  ])('reuses same-run status only since this entry (%s)', updatedAt => {
    const source = readRepoFile('scripts/drain-pr-queue.sh');
    const start = source.indexOf('queue_reentry_receipt_is_recoverable() {');
    const end =
      source.indexOf(
        '\n}\n',
        source.indexOf('record_queue_reentry_receipt() {')
      ) + 2;
    const target = 'https://github.com/JovieInc/Jovie/actions/runs/1';
    const status = {
      id: 1,
      context: 'jovie-queue-admission/v2',
      state: 'success',
      description: `checkpoint=source-qualified;main=${HEAD};pr=14359`,
      target_url: target,
      updated_at: updatedAt,
      creator: { type: 'Bot', login: CANONICAL_NATIVE_MUTATION_ACTOR },
    };
    const result = spawnSync(
      'bash',
      [
        '-c',
        `${source.slice(start, end)}
canonical_admission_producer_is_active() { return 0; }
canonical_admission_receipt_has_provenance() { return 0; }
fleet_hold_target_url() { echo "$TARGET"; }
gh_retry() { printf '%s' "$STATUSES"; }
node() { return 0; }
gh_mutate_retry() { echo STATUS_WRITE >&2; }
record_queue_reentry_receipt 14359 "$EXPECTED_HEAD" "$EXPECTED_ENTRY" "2026-07-15T00:00:00Z"
`,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          DRY_RUN: '0',
          DRAIN_PROMOTION_MODE: 'normal',
          FLEET_POLICY_MAIN_SHA: HEAD,
          EXPECTED_HEAD: HEAD,
          EXPECTED_ENTRY: ENTRY_ID,
          REPO: REPOSITORY,
          QUEUE_REENTRY_CONTEXT: 'jovie-queue-admission/v2',
          FLEET_HOLD_APP_USER: CANONICAL_NATIVE_MUTATION_ACTOR,
          TARGET: target,
          STATUSES: JSON.stringify([[status]]),
        },
      }
    );
    expect(result.status).toBe(0);
    expect(result.stderr.includes('STATUS_WRITE')).toBe(
      updatedAt < QUEUE_ENTRY.enqueuedAt
    );
    expect(result.stdout.includes('already recorded')).toBe(
      updatedAt === QUEUE_ENTRY.enqueuedAt
    );
  });
  it.each([
    false,
    true,
  ])('never publishes or reuses a receipt after failed membership proof (reuse=%s)', reuse => {
    const source = readRepoFile('scripts/drain-pr-queue.sh');
    const start = source.indexOf('record_queue_reentry_receipt() {');
    const end = source.indexOf('\n}\n', start) + 2;
    const result = spawnSync(
      'bash',
      [
        '-c',
        `${source.slice(start, end)}
canonical_admission_producer_is_active() { return 0; }
fleet_hold_target_url() { echo https://github.com/JovieInc/Jovie/actions/runs/1; }
queue_reentry_receipt_is_recoverable() { lookup_finished=1; return ${reuse ? 0 : 1}; }
node() { [[ "$lookup_finished" == 1 ]] || return 0; printf '%s\\n' "$*" >&2; return 1; }
gh_mutate_retry() { echo STATUS_WRITE; }
record_queue_reentry_receipt 14359 "$EXPECTED_HEAD" "$EXPECTED_ENTRY" "2026-07-15T00:00:00Z"
`,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          DRY_RUN: '0',
          DRAIN_PROMOTION_MODE: 'normal',
          FLEET_POLICY_MAIN_SHA: HEAD,
          EXPECTED_HEAD: HEAD,
          EXPECTED_ENTRY: ENTRY_ID,
        },
      }
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      `prove-admission 14359 ${HEAD} ${ENTRY_ID}`
    );
    expect(result.stdout).not.toMatch(/STATUS_WRITE|already recorded/);
  });
  const queued = () =>
    prState({ isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY });
  it.each([
    'existing',
    'racing',
  ])('rejects %s human membership despite an authenticated bot caller', async phase => {
    const payload = canonicalMembership(queued());
    Object.assign(payload.data.repository.pullRequest.timelineItems.nodes[0], {
      actor: { __typename: 'User', login: 'itstimwhite' },
      enqueuer: { login: 'itstimwhite' },
    });
    const runner = createNativeRunner({
      states: phase === 'existing' ? [queued()] : [prState(), queued()],
      membershipPayload: payload,
    });
    await expect(enroll(runner)).rejects.toMatchObject({
      code: 'noncanonical_queue_membership',
    });
    expect(invokedEnrollment(runner)).toBe(phase === 'racing');
  });
  it.each([
    'head',
    'entry',
    'entry-actor',
    'event-time',
    'event-missing',
    'removed',
    'malformed',
    'api-error',
  ])('refuses changed or uncertain %s before publication', async change => {
    const payload = canonicalMembership(queued());
    const pr = payload.data.repository.pullRequest;
    if (change === 'entry-actor')
      pr.mergeQueueEntry.enqueuer = {
        __typename: 'User',
        login: 'itstimwhite',
      };
    if (change === 'head') pr.headRefOid = OTHER_HEAD;
    if (change === 'entry')
      pr.mergeQueueEntry = { ...QUEUE_ENTRY, id: 'replacement-entry' };
    if (change === 'event-time')
      pr.timelineItems.nodes[0].createdAt = '2026-07-14T00:00:00Z';
    if (change === 'event-missing') pr.timelineItems.nodes = [];
    if (change === 'removed')
      pr.timelineItems.nodes[0].__typename = 'RemovedFromMergeQueueEvent';
    if (change === 'malformed') pr.timelineItems.pageInfo.hasNextPage = true;
    const runner = createNativeRunner({
      membershipPayload:
        change === 'api-error'
          ? { errors: [{ message: 'unavailable' }] }
          : payload,
    });
    const write = vi.fn();
    await expect(
      runCli(['prove-admission', '14359', HEAD, ENTRY_ID], {
        runner,
        env: {},
        write,
      })
    ).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
    expect(invokedNativeMutation(runner)).toBe(false);
  });
  it('certifies the fresh matching bot entry through the publication CLI', async () => {
    const runner = createNativeRunner({
      membershipPayload: canonicalMembership(queued()),
    });
    const write = vi.fn();
    await runCli(['prove-admission', '14359', HEAD, ENTRY_ID], {
      runner,
      env: {},
      write,
    });
    expect(JSON.parse(write.mock.calls[0][0])).toMatchObject({
      entryId: ENTRY_ID,
      eventId: 'event-current',
      state: { headRefOid: HEAD },
    });
    expect(invokedNativeMutation(runner)).toBe(false);
  });
  it('requires an observed entry identity', async () => {
    await expect(
      proveCanonicalMembership({
        backend: 'native',
        number: 14359,
        expectedHeadOid: HEAD,
        expectedEntryId: '',
      })
    ).rejects.toMatchObject({ code: 'invalid_queue_entry' });
  });
});

describe('native enrollment', () => {
  it('uses the native GraphQL mutation and proves a positioned queue receipt', async () => {
    const runner = createNativeRunner({
      states: [
        prState(),
        prState({
          isInMergeQueue: true,
          mergeQueueEntry: QUEUE_ENTRY,
        }),
      ],
    });
    const result = await enroll(runner);
    expect(result).toMatchObject({
      backend: 'native',
      changed: true,
      mutationActor: CANONICAL_NATIVE_MUTATION_ACTOR,
    });
    const mutationCall = runner.mock.calls.find(([args]) =>
      queryText(args).includes('enablePullRequestAutoMerge')
    )?.[0];
    expect(mutationCall).toEqual(
      expect.arrayContaining([
        '-f',
        `pullRequestId=${PR_ID}`,
        '-f',
        `expectedHeadOid=${HEAD}`,
      ])
    );
    expect(queryText(mutationCall)).toContain('mergeMethod:SQUASH');
    expect(queryText(mutationCall)).toContain('expectedHeadOid:$expectedHeadOid');
  });

  it('polls through stale reads until the exact-head enrollment is authoritative', async () => {
    const wait = vi.fn(async () => {});
    const runner = createNativeRunner({
      states: [
        prState(),
        prState(),
        prState(),
        prState({
          isInMergeQueue: true,
          mergeQueueEntry: QUEUE_ENTRY,
        }),
      ],
    });
    await expect(
      enroll(runner, {
        postconditionAttempts: 6,
        postconditionDelayMs: 2_000,
        wait,
      })
    ).resolves.toMatchObject({
      changed: true,
      postconditionAttempts: 3,
      state: { headRefOid: HEAD, queued: true },
    });
    expect(wait).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenNthCalledWith(1, 2_000);
    expect(wait).toHaveBeenNthCalledWith(2, 2_000);
  });

  it('fails closed with mutation stderr after bounded authoritative reads', async () => {
    const wait = vi.fn(async () => {});
    const runner = createNativeRunner({
      states: [prState(), prState(), prState()],
      enableResult: {
        code: 1,
        stdout: '',
        stderr: 'GraphQL: Pull request head SHA changed',
      },
    });
    await expect(
      enroll(runner, {
        postconditionAttempts: 2,
        postconditionDelayMs: 2_000,
        wait,
      })
    ).rejects.toMatchObject({
      code: 'enrollment_postcondition_failed',
      message: expect.stringContaining(
        'mutation error: enrolling PR #14359 with native failed with exit code 1: GraphQL: Pull request head SHA changed'
      ),
      details: {
        mutationError: {
          code: 'gh_command_failed',
          details: { stderr: 'GraphQL: Pull request head SHA changed' },
        },
        postconditionAttempts: 2,
        state: { headRefOid: HEAD, queued: false },
      },
    });
    expect(wait).toHaveBeenCalledTimes(1);
  });

  it('refuses a changed head before invoking the enrollment mutation', async () => {
    const runner = createNativeRunner({
      states: [prState({ headRefOid: OTHER_HEAD })],
    });
    await expect(enroll(runner)).rejects.toMatchObject({
      code: 'head_changed',
    });
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('refuses to arm a PR whose base is not main before invoking enrollment', async () => {
    const runner = createNativeRunner({
      states: [prState({ baseRefName: 'feat/parent-branch' })],
    });
    await expect(enroll(runner)).rejects.toMatchObject({
      code: 'non_main_base',
    });
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('refuses a parked PR that has left draft, armed or not', async () => {
    const body = '<!-- jovie-auto-ready: park -->';
    for (const autoMergeRequest of [null, AUTO_MERGE]) {
      const runner = createNativeRunner({
        states: [prState({ body, autoMergeRequest })],
      });
      await expect(enroll(runner)).rejects.toMatchObject({
        code: 'park_marker',
        message: 'skip #14359: park-marker',
      });
      expect(invokedEnrollment(runner)).toBe(false);
    }
  });

  it('leaves an already queued PR queued when it is parked', async () => {
    const queued = prState({
      body: '<!-- jovie-auto-ready: park -->',
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
    });
    const runner = createNativeRunner({ states: [queued] });
    await expect(enroll(runner)).resolves.toMatchObject({ changed: false });
    expect(invokedNativeMutation(runner)).toBe(false);
  });

  it.each([
    'queue-deferred',
    'hold',
    'gated',
    'incident',
  ])('refuses the machine hold %s before invoking enrollment', async label => {
    const runner = createNativeRunner({
      states: [prState({ labels: { nodes: [{ name: label }] } })],
    });
    await expect(enroll(runner)).rejects.toMatchObject({
      code: 'held_pull_request',
      details: { labels: [label] },
    });
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it.each([
    'human-review-required',
    'needs-human',
    'needs-human-review',
    'needs-human-taste',
    'needs:taste',
    'no-auto',
    'no-auto-merge',
    'no-automerge',
    'taste',
  ])('ignores the legacy %s label during native enrollment', async label => {
    const queued = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
      labels: { nodes: [{ name: label }] },
    });
    const runner = createNativeRunner({
      states: [prState({ labels: { nodes: [{ name: label }] } }), queued],
    });
    await expect(enroll(runner)).resolves.toMatchObject({
      changed: true,
      state: { queued: true },
    });
    expect(invokedEnrollment(runner)).toBe(true);
  });

  it('refuses a delayed queue entry when a hard hold appears after SNAP', async () => {
    const queuedAndHeld = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
      autoMergeRequest: AUTO_MERGE,
      labels: { nodes: [{ name: 'queue-deferred' }] },
    });
    const runner = createNativeRunner({
      states: [prState(), queuedAndHeld],
    });
    await expect(
      enroll(runner, { postconditionAttempts: 2, wait: async () => {} })
    ).rejects.toMatchObject({
      code: 'held_pull_request',
      details: { labels: ['queue-deferred'] },
    });
    expect(invokedEnrollment(runner)).toBe(true);
  });

  it('preserves existing native intent across discovery without claiming queue membership', async () => {
    const runner = createNativeRunner({
      states: [
        prState({ autoMergeRequest: AUTO_MERGE }),
        prState({ autoMergeRequest: AUTO_MERGE }),
      ],
    });
    await expect(
      enroll(runner, { postconditionAttempts: 1 })
    ).resolves.toMatchObject({
      changed: false,
      disposition: 'auto-merge-pending',
      state: {
        autoMergeEnabled: true,
        mergeQueueEntry: null,
        queued: false,
      },
    });
    expect(invokedNativeMutation(runner)).toBe(false);
  });

  it('no-ops only after GraphQL proves queue state and position', async () => {
    const runner = createNativeRunner({
      states: [
        prState({
          isInMergeQueue: true,
          mergeQueueEntry: QUEUE_ENTRY,
          autoMergeRequest: AUTO_MERGE,
        }),
      ],
    });
    const result = await enroll(runner);
    expect(result).toMatchObject({
      changed: false,
      state: {
        queued: true,
        mergeQueueEntry: { state: 'QUEUED', position: 1 },
      },
    });
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('accepts a positioned queue entry after GitHub advances it to checks', async () => {
    const runner = createNativeRunner({
      states: [
        prState({
          isInMergeQueue: true,
          mergeQueueEntry: { ...QUEUE_ENTRY, state: 'AWAITING_CHECKS' },
          autoMergeRequest: AUTO_MERGE,
        }),
      ],
    });
    const result = await enroll(runner);
    expect(result.changed).toBe(false);
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it.each([
    ['missing id', { state: 'QUEUED', position: 1 }],
    ['unknown state', { ...QUEUE_ENTRY, state: 'UNKNOWN' }],
    ['missing position', { id: ENTRY_ID, state: 'QUEUED' }],
    ['missing enqueuedAt', { id: ENTRY_ID, state: 'QUEUED', position: 1 }],
    ['malformed enqueuedAt', { ...QUEUE_ENTRY, enqueuedAt: 'not-a-date' }],
    ['zero position', { ...QUEUE_ENTRY, position: 0 }],
    ['negative position', { ...QUEUE_ENTRY, position: -1 }],
    ['fractional position', { ...QUEUE_ENTRY, position: 1.5 }],
  ])('fails closed on a queue entry with %s', async (_name, mergeQueueEntry) => {
    const runner = createNativeRunner({
      states: [prState({ isInMergeQueue: true, mergeQueueEntry })],
    });
    await expect(enroll(runner)).rejects.toMatchObject({
      code: 'incomplete_queue_state',
    });
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('reconciles an errored mutation only when a later read proves queue membership', async () => {
    const runner = createNativeRunner({
      states: [
        prState(),
        prState({ isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY }),
      ],
      enableResult: {
        code: 1,
        stdout: '',
        stderr: 'GraphQL transport closed after dispatch',
      },
    });
    await expect(enroll(runner)).resolves.toMatchObject({
      changed: true,
      reconciledAfterCommandError: true,
      state: { mergeQueueEntry: QUEUE_ENTRY },
    });
  });

  it('fails closed when the head changes after the mutation', async () => {
    const runner = createNativeRunner({
      states: [prState(), prState({ headRefOid: OTHER_HEAD })],
    });
    await expect(enroll(runner)).rejects.toMatchObject({
      code: 'head_changed',
    });
    expect(invokedEnrollment(runner)).toBe(true);
  });

  it('treats GraphQL errors as an unproven mutation and fails after bounded reads', async () => {
    const runner = createNativeRunner({
      states: [prState(), prState()],
      enableResult: ok({ errors: [{ message: 'auto-merge unavailable' }] }),
    });
    await expect(
      enroll(runner, { postconditionAttempts: 1 })
    ).rejects.toMatchObject({
      code: 'enrollment_postcondition_failed',
      details: { mutationError: { code: 'github_graphql_error' } },
    });
  });

  it('preserves new native intent pending checks after bounded membership reads', async () => {
    const wait = vi.fn(async () => {});
    const successOnly = prState({ autoMergeRequest: AUTO_MERGE });
    const runner = createNativeRunner({
      states: [prState(), successOnly, successOnly],
    });
    await expect(
      enroll(runner, {
        postconditionAttempts: 2,
        postconditionDelayMs: 2_000,
        wait,
      })
    ).resolves.toMatchObject({
      changed: true,
      disposition: 'auto-merge-pending',
      state: {
        autoMergeRequest: AUTO_MERGE,
        mergeQueueEntry: null,
        queued: false,
      },
    });
    expect(invokedEnrollment(runner)).toBe(true);
    expect(wait).toHaveBeenCalledTimes(1);
  });

  it.each([
    {},
    { enabledAt: 'invalid' },
    { enabledAt: null },
  ])('rejects malformed native intent %j without claiming membership', async autoMergeRequest => {
    const runner = createNativeRunner({
      states: [prState(), prState({ autoMergeRequest })],
    });
    await expect(
      enroll(runner, { postconditionAttempts: 1 })
    ).rejects.toMatchObject({ code: 'enrollment_postcondition_failed' });
  });

  it.each([
    'hold',
    'gated',
    'incident',
    'queue-deferred',
  ])('rejects pending intent when %s appears after the mutation', async label => {
    const runner = createNativeRunner({
      states: [
        prState(),
        prState({
          autoMergeRequest: AUTO_MERGE,
          labels: { nodes: [{ name: label }] },
        }),
      ],
    });
    await expect(
      enroll(runner, { postconditionAttempts: 1 })
    ).rejects.toMatchObject({ code: 'held_pull_request' });
  });

  it('reconciles a transport error only when exact native intent is observed', async () => {
    const runner = createNativeRunner({
      states: [prState(), prState({ autoMergeRequest: AUTO_MERGE })],
      enableResult: ok({ errors: [{ message: 'request interrupted' }] }),
    });
    await expect(
      enroll(runner, { postconditionAttempts: 1 })
    ).resolves.toMatchObject({
      disposition: 'auto-merge-pending',
      reconciledAfterCommandError: true,
      state: { queued: false },
    });
  });
});

describe('native dequeue', () => {
  const draftEvent = overrides => ({
    action: 'converted_to_draft', repository: { full_name: REPOSITORY },
    pull_request: { number: 14359, draft: true, head: { sha: HEAD, repo: { full_name: REPOSITORY } } },
    ...overrides,
  });

  it.each([
    undefined,
    draftEvent({ action: 'ready_for_review' }),
    draftEvent({ repository: { full_name: 'other/repo' } }),
    draftEvent({ pull_request: { number: 14359, draft: true, head: { sha: HEAD, repo: { full_name: 'fork/repo' } } } }),
    draftEvent({ pull_request: { number: 14359, draft: false } }),
  ])('ignores callbacks without exact same-repo draft authority', async event => {
    const runner = vi.fn();
    await expect(reconcileDraftQueueEntry({ event, repository: REPOSITORY, runner }))
      .resolves.toMatchObject({ skipped: true, reason: 'not-draft-event' });
    expect(runner).not.toHaveBeenCalled();
  });

  it('a stale conversion cannot dequeue a replacement head', async () => {
    const runner = createNativeRunner({ states: [prState({ headRefOid: OTHER_HEAD, isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY })] });
    await expect(reconcileDraftQueueEntry({ ...nativeOptions(runner), event: draftEvent() }))
      .resolves.toMatchObject({ changed: false, skipped: true, reason: 'head-changed' });
    expect(invokedNativeMutation(runner)).toBe(false);
  });

  it.each([
    ['ready with intent', { isDraft: false, autoMergeRequest: AUTO_MERGE }, 'dequeue_draft_raced'],
    ['merged', { state: 'MERGED', isDraft: true }, 'dequeue_draft_raced'],
    ['closed', { state: 'CLOSED', isDraft: true }, 'dequeue_draft_raced'],
    ['unknown', { state: 'UNKNOWN', isDraft: true }, 'dequeue_draft_raced'],
    ['ready without intent', { isDraft: false }, 'dequeue_draft_raced'],
    ['replacement head', { headRefOid: OTHER_HEAD, isDraft: true }, 'dequeue_head_raced'],
  ])('draft cleanup requires a head and rejects %s after dequeue', async (_name, terminal, code) => {
    await expect(dequeuePullRequest({ ...nativeOptions(vi.fn()), requireDraft: true }))
      .rejects.toMatchObject({ code: 'expected_head_required' });
    const queued = prState({ isDraft: true, isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY });
    const runner = createNativeRunner({ states: [queued, queued, prState(terminal)] });
    await expect(reconcileDraftQueueEntry({ ...nativeOptions(runner), event: draftEvent() }))
      .rejects.toMatchObject({ code });
    expect(runner.mock.calls.some(([args]) => queryText(args).includes('disablePullRequestAutoMerge'))).toBe(false);
  });
  it.each([
    ['already merged outside queue', [prState({ state: 'MERGED', isDraft: true })]],
    ['already closed outside queue', [prState({ state: 'CLOSED', isDraft: true })]],
    ['unknown state outside queue', [prState({ state: 'UNKNOWN', isDraft: true })]],
    ['ready outside queue', [prState({ isDraft: false })]],
    ['already ready', [prState({ isDraft: false, isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY })]],
    ['ready during revalidation', [
      prState({ isDraft: true, isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY }),
      prState({ isDraft: false, isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY }),
    ]],
  ])('draft cleanup preserves a qualified head that is %s', async (_name, states) => {
    const runner = createNativeRunner({ states });
    await expect(dequeuePullRequest({ ...nativeOptions(runner), expectedHeadOid: HEAD, requireDraft: true }))
      .resolves.toMatchObject({ changed: false, skipped: true, reason: 'not-open-draft' });
    expect(invokedNativeMutation(runner)).toBe(false);
  });

  it.each([false, true])('removes a stale draft queue entry without changing author readiness (command error=%s)', async commandError => {
    const queued = prState({ isDraft: true, isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY });
    const runner = createNativeRunner({ states: [queued, queued, prState({ isDraft: true })] });
    const invoke = async args => {
      const result = await runner(args);
      return commandError && queryText(args).includes('dequeuePullRequest')
        ? { code: 1, stdout: '', stderr: 'fixture interrupted response' } : result;
    };
    await expect(dequeuePullRequest({ ...nativeOptions(invoke), expectedHeadOid: HEAD, requireDraft: true }))
      .resolves.toMatchObject({ changed: true, guardedQueueEntry: { id: ENTRY_ID }, state: { isDraft: true, headRefOid: HEAD, mergeQueueEntry: null } });
    expect(runner.mock.calls.filter(([args]) => queryText(args).includes('dequeuePullRequest'))).toHaveLength(1);
  });

  it.each([{ state: 'MERGED', isDraft: true }, { state: 'OPEN', isDraft: false }])('draft cleanup rejects a raced auto-merge disable readback: %j', async terminal => {
    const queued = prState({ isDraft: true, isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY });
    const runner = createNativeRunner({ states: [queued, queued, prState({ isDraft: true, autoMergeRequest: AUTO_MERGE }), prState(terminal)] });
    await expect(reconcileDraftQueueEntry({ ...nativeOptions(runner), event: draftEvent() })).rejects.toMatchObject({ code: 'dequeue_draft_raced' });
    expect(runner.mock.calls.filter(([args]) => queryText(args).includes('disablePullRequestAutoMerge'))).toHaveLength(1);
  });
  it.each(['OPEN', 'MERGED', 'CLOSED', 'UNKNOWN'])('generic absent-entry dequeue preserves %s state', async state => {
    const runner = createNativeRunner({ states: [prState({ state, isDraft: true })] });
    await expect(dequeue(runner)).resolves.toMatchObject({ changed: false, state: { state, isDraft: true } });
    expect(invokedNativeMutation(runner)).toBe(false);
    if (state === 'OPEN') {
      const draftRunner = createNativeRunner({ states: [prState({ isDraft: true })] });
      await expect(dequeuePullRequest({ ...nativeOptions(draftRunner), expectedHeadOid: HEAD, requireDraft: true })).resolves.toMatchObject({ changed: false, state: { state: 'OPEN', isDraft: true, headRefOid: HEAD } });
      expect(invokedNativeMutation(draftRunner)).toBe(false);
    }
  });

  it('rejects guarded CLI dequeue without the sole-writer authorization', async () => {
    const runner = vi.fn();
    await expect(
      runCli(['dequeue-ineligible', '14359', HEAD], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
        },
        runner,
        write: vi.fn(),
      })
    ).rejects.toMatchObject({ code: 'native_mutation_unauthorized' });
    expect(runner).not.toHaveBeenCalled();
  });

  it('dequeues the queue entry and disables auto-merge using the PullRequest id', async () => {
    const runner = createNativeRunner({
      states: [
        prState({
          isInMergeQueue: true,
          mergeQueueEntry: QUEUE_ENTRY,
          autoMergeRequest: AUTO_MERGE,
        }),
        prState({ autoMergeRequest: AUTO_MERGE }),
        prState(),
      ],
    });
    await expect(dequeue(runner)).resolves.toMatchObject({
      backend: 'native',
      changed: true,
      mutationActor: CANONICAL_NATIVE_MUTATION_ACTOR,
    });
    const dequeueCall = runner.mock.calls.find(([args]) =>
      queryText(args).includes('dequeuePullRequest')
    )?.[0];
    const disableCall = runner.mock.calls.find(([args]) =>
      queryText(args).includes('disablePullRequestAutoMerge')
    )?.[0];
    expect(dequeueCall).toContain(`id=${PR_ID}`);
    expect(dequeueCall).not.toContain(`id=${ENTRY_ID}`);
    expect(disableCall).toContain(`pullRequestId=${PR_ID}`);
  });

  it('fails closed when the final authoritative state remains queued', async () => {
    const stuck = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
      autoMergeRequest: AUTO_MERGE,
    });
    const runner = createNativeRunner({ states: [stuck, stuck, stuck] });
    await expect(dequeue(runner)).rejects.toMatchObject({
      code: 'dequeue_postcondition_failed',
    });
  });

  it('runs the guarded CLI through live entry revalidation and external mutations', async () => {
    const queued = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
      autoMergeRequest: AUTO_MERGE,
    });
    const readRunner = createNativeRunner({
      states: [
        queued,
        queued,
        prState({ autoMergeRequest: AUTO_MERGE }),
        prState(),
      ],
    });
    const mutationRunner = createNativeRunner();
    const write = vi.fn();
    await expect(
      runCli(['dequeue-ineligible', '14359', HEAD], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
          MERGE_QUEUE_NATIVE_AUTHORIZATION: 'test-fixture',
        },
        runner: readRunner,
        mutationRunner,
        write,
      })
    ).resolves.toMatchObject({
      changed: true,
      guardedQueueEntry: {
        id: ENTRY_ID,
        enqueuedAt: QUEUE_ENTRY.enqueuedAt,
      },
    });
    expect(
      readRunner.mock.calls.filter(([args]) =>
        queryText(args).includes('MergeQueuePullRequestState')
      )
    ).toHaveLength(4);
    expect(invokedNativeMutation(readRunner)).toBe(false);
    expect(invokedMutationActorCheck(mutationRunner)).toBe(true);
    expect(
      mutationRunner.mock.calls.some(([args]) =>
        queryText(args).includes('dequeuePullRequest')
      )
    ).toBe(true);
    expect(
      mutationRunner.mock.calls.some(([args]) =>
        queryText(args).includes('disablePullRequestAutoMerge')
      )
    ).toBe(true);
    expect(JSON.parse(write.mock.calls[0][0])).toMatchObject({
      changed: true,
      state: { headRefOid: HEAD, isInMergeQueue: false },
    });
  });

  it('suppresses the guarded CLI when the exact head changed before mutation', async () => {
    const readRunner = createNativeRunner({
      states: [
        prState({
          headRefOid: OTHER_HEAD,
          isInMergeQueue: true,
          mergeQueueEntry: QUEUE_ENTRY,
        }),
      ],
    });
    const mutationRunner = createNativeRunner();
    await expect(
      runCli(['dequeue-ineligible', '14359', HEAD], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
          MERGE_QUEUE_NATIVE_AUTHORIZATION: 'test-fixture',
        },
        runner: readRunner,
        mutationRunner,
        write: vi.fn(),
      })
    ).resolves.toMatchObject({
      changed: false,
      skipped: true,
      reason: 'head-changed',
    });
    expect(invokedNativeMutation(mutationRunner)).toBe(false);
  });

  it.each([
    ['id', { id: 'MQE_kwDO_replacement_entry' }],
    ['enqueuedAt', { enqueuedAt: '2026-07-15T00:01:00Z' }],
  ])('suppresses mutation when the live queue entry %s changed after observation', async (_field, replacement) => {
    const queued = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
    });
    const replaced = prState({
      isInMergeQueue: true,
      mergeQueueEntry: {
        ...QUEUE_ENTRY,
        ...replacement,
      },
    });
    const readRunner = createNativeRunner({ states: [queued, replaced] });
    const mutationRunner = createNativeRunner();
    await expect(
      runCli(['dequeue-ineligible', '14359', HEAD], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
          MERGE_QUEUE_NATIVE_AUTHORIZATION: 'test-fixture',
        },
        runner: readRunner,
        mutationRunner,
        write: vi.fn(),
      })
    ).resolves.toMatchObject({
      changed: false,
      skipped: true,
      reason: 'queue-entry-changed',
      guardedQueueEntry: {
        id: ENTRY_ID,
        enqueuedAt: QUEUE_ENTRY.enqueuedAt,
      },
    });
    expect(invokedNativeMutation(mutationRunner)).toBe(false);
  });

  it('reports a head race after dequeue without mutating replacement auto-merge', async () => {
    const queued = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
    });
    const readRunner = createNativeRunner({
      states: [
        queued,
        queued,
        prState({ headRefOid: OTHER_HEAD, autoMergeRequest: AUTO_MERGE }),
      ],
    });
    const mutationRunner = createNativeRunner();
    await expect(
      runCli(['dequeue-ineligible', '14359', HEAD], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
          MERGE_QUEUE_NATIVE_AUTHORIZATION: 'test-fixture',
        },
        runner: readRunner,
        mutationRunner,
        write: vi.fn(),
      })
    ).rejects.toMatchObject({
      code: 'dequeue_head_raced',
      details: { expectedHeadOid: HEAD },
    });
    expect(
      mutationRunner.mock.calls.some(([args]) =>
        queryText(args).includes('dequeuePullRequest')
      )
    ).toBe(true);
    expect(
      mutationRunner.mock.calls.some(([args]) =>
        queryText(args).includes('disablePullRequestAutoMerge')
      )
    ).toBe(false);
  });
});

describe('exact-head queue receipt proof', () => {
  const selectorRow = {
    n: 16068,
    draft: false,
    m: 'MERGEABLE',
    base: 'main',
    fail: [],
    q: false,
    L: [],
    headOid: HEAD,
    iso: false,
  };

  it('accepts persisted isInMergeQueue plus a positioned mergeQueueEntry', async () => {
    const state = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
    });
    expect(hasAuthoritativeExactHeadQueueReceipt(state, HEAD)).toBe(true);
    expect(explainExactHeadQueueReceipt(state, HEAD)).toEqual({
      ok: true,
      reason: 'queued',
    });
    const runner = createNativeRunner({ states: [state] });
    await expect(
      proveExactHeadQueueReceipt(
        nativeOptions(runner, { expectedHeadOid: HEAD })
      )
    ).resolves.toMatchObject({
      ok: true,
      attempts: 1,
      state: {
        isInMergeQueue: true,
        queued: true,
        mergeQueueEntry: QUEUE_ENTRY,
      },
    });
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('polls through delayed authoritative reads until the receipt appears', async () => {
    const wait = vi.fn(async () => {});
    const runner = createNativeRunner({
      states: [
        prState({ autoMergeRequest: AUTO_MERGE }),
        prState({ autoMergeRequest: AUTO_MERGE }),
        prState({
          isInMergeQueue: true,
          mergeQueueEntry: QUEUE_ENTRY,
          autoMergeRequest: AUTO_MERGE,
        }),
      ],
    });
    await expect(
      proveExactHeadQueueReceipt(
        nativeOptions(runner, {
          expectedHeadOid: HEAD,
          postconditionAttempts: 6,
          postconditionDelayMs: 2_000,
          wait,
        })
      )
    ).resolves.toMatchObject({
      ok: true,
      attempts: 3,
      state: { isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY },
    });
    expect(wait).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenNthCalledWith(1, 2_000);
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('classifies selector no-ops without requiring the native backend', () => {
    const result = spawnSync(
      process.execPath,
      [
        'scripts/merge-queue-backend.mjs',
        'explain-selector',
        '16068',
        HEAD,
        'normal',
        '15',
      ],
      {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          MERGE_QUEUE_BACKEND: 'test-label-fixture',
        },
        input: JSON.stringify([selectorRow]),
      }
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({
      observed: true,
      queued: false,
      eligible: true,
      reason: 'eligible',
    });
  });

  it('does not treat a delayed native entry as a receipt when a hard hold is live', async () => {
    const queuedAndHeld = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
      labels: { nodes: [{ name: 'queue-deferred' }] },
    });
    expect(hasAuthoritativeExactHeadQueueReceipt(queuedAndHeld, HEAD)).toBe(
      true
    );
    expect(canAcceptExactHeadQueueReceipt(queuedAndHeld, HEAD)).toBe(false);
    expect(explainExactHeadQueueReceipt(queuedAndHeld, HEAD)).toEqual({
      ok: false,
      reason: 'held-by=queue-deferred',
    });

    const runner = createNativeRunner({ states: [queuedAndHeld] });
    await expect(
      proveExactHeadQueueReceipt(
        nativeOptions(runner, { expectedHeadOid: HEAD })
      )
    ).resolves.toMatchObject({
      ok: false,
      attempts: 1,
      explanation: { ok: false, reason: 'held-by=queue-deferred' },
    });
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('rejects auto-merge success without an authoritative native queue entry', async () => {
    const wait = vi.fn(async () => {});
    const autoMergeOnly = prState({ autoMergeRequest: AUTO_MERGE });
    expect(hasAuthoritativeExactHeadQueueReceipt(autoMergeOnly, HEAD)).toBe(
      false
    );
    expect(explainExactHeadQueueReceipt(autoMergeOnly, HEAD)).toEqual({
      ok: false,
      reason:
        'isInMergeQueue=false mergeQueueEntry=null autoMergeRequest=present (auto-merge intent is not membership)',
    });

    const runner = createNativeRunner({
      states: [autoMergeOnly, autoMergeOnly],
    });
    await expect(
      proveExactHeadQueueReceipt(
        nativeOptions(runner, {
          expectedHeadOid: HEAD,
          postconditionAttempts: 2,
          postconditionDelayMs: 2_000,
          wait,
        })
      )
    ).resolves.toMatchObject({
      ok: false,
      attempts: 2,
      explanation: {
        ok: false,
        reason:
          'isInMergeQueue=false mergeQueueEntry=null autoMergeRequest=present (auto-merge intent is not membership)',
      },
    });
    expect(wait).toHaveBeenCalledTimes(1);
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('explains a selector no-op instead of a generic missing receipt', () => {
    expect(
      explainExactHeadAdmissionSelector({
        snapshot: [{ ...selectorRow, m: 'UNKNOWN' }],
        admissionPr: 16068,
        admissionHead: HEAD,
        promotionMode: 'normal',
        enrollSlots: 15,
      })
    ).toEqual({
      observed: true,
      queued: false,
      eligible: false,
      reason: 'mergeable=UNKNOWN',
    });
  });

  it('admits only an attested controller repair in controller-repair-only mode', () => {
    const input = {
      admissionPr: 16068,
      admissionHead: HEAD,
      promotionMode: 'controller-repair-only',
      enrollSlots: 1,
    };
    expect(
      explainExactHeadAdmissionSelector({
        ...input,
        snapshot: [{ ...selectorRow, controllerRepair: true }],
      })
    ).toEqual({
      observed: true,
      queued: false,
      eligible: true,
      reason: 'eligible',
    });
    expect(
      explainExactHeadAdmissionSelector({
        ...input,
        snapshot: [{ ...selectorRow, controllerRepair: false }],
      })
    ).toMatchObject({
      eligible: false,
      reason: 'promotion-mode=controller-repair-only',
    });
  });

  it('does not treat snapshot auto-merge intent as queued membership', () => {
    expect(
      explainExactHeadAdmissionSelector({
        snapshot: [{ ...selectorRow, q: false, autoMergeRequest: AUTO_MERGE }],
        admissionPr: 16068,
        admissionHead: HEAD,
        promotionMode: 'normal',
        enrollSlots: 15,
      })
    ).toEqual({
      observed: true,
      queued: false,
      eligible: true,
      reason: 'eligible',
    });
  });

  it.each([
    'human-review-required',
    'needs-human',
    'needs-human-review',
    'needs-human-taste',
    'needs:taste',
    'no-auto',
    'no-auto-merge',
    'no-automerge',
    'taste',
  ])('ignores the legacy %s label in exact-head selection', label => {
    expect(SELECTOR_BLOCKING_LABELS.has(label)).toBe(false);
    expect(HARD_HOLD_LABELS.has(label)).toBe(false);
    const snapshot = [{ ...selectorRow, L: [label] }];
    for (const promotionMode of ['normal', 'hold-intake', 'draft-only']) {
      expect(
        explainExactHeadAdmissionSelector({
          snapshot,
          admissionPr: 16068,
          admissionHead: HEAD,
          promotionMode,
          enrollSlots: 15,
        })
      ).toEqual({
        observed: true,
        queued: false,
        eligible: true,
        reason: 'eligible',
      });
    }
  });

  it.each([
    'hold',
    'gated',
    'incident',
  ])('blocks exact-head selection on the machine hold %s', label => {
    expect(SELECTOR_BLOCKING_LABELS.has(label)).toBe(true);
    expect(HARD_HOLD_LABELS.has(label)).toBe(true);
    expect(
      explainExactHeadAdmissionSelector({
        snapshot: [{ ...selectorRow, L: [label] }],
        admissionPr: 16068,
        admissionHead: HEAD,
        promotionMode: 'normal',
        enrollSlots: 15,
      })
    ).toMatchObject({ eligible: false, reason: `held-by=${label}` });
  });

  it.each([
    'human-review-required',
    'needs-human',
    'needs-human-review',
    'needs-human-taste',
    'needs:taste',
    'no-auto',
    'no-auto-merge',
    'no-automerge',
    'taste',
  ])('accepts an exact-head native receipt carrying legacy %s', async label => {
    const queuedAndHeld = prState({
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
      labels: { nodes: [{ name: label }] },
    });
    expect(hasAuthoritativeExactHeadQueueReceipt(queuedAndHeld, HEAD)).toBe(
      true
    );
    expect(canAcceptExactHeadQueueReceipt(queuedAndHeld, HEAD)).toBe(true);
    expect(explainExactHeadQueueReceipt(queuedAndHeld, HEAD)).toEqual({
      ok: true,
      reason: 'queued',
    });

    const runner = createNativeRunner({ states: [queuedAndHeld] });
    await expect(
      proveExactHeadQueueReceipt(
        nativeOptions(runner, { expectedHeadOid: HEAD })
      )
    ).resolves.toMatchObject({
      ok: true,
      attempts: 1,
      explanation: { ok: true, reason: 'queued' },
    });
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('proves a native receipt without mutation authorization', async () => {
    const runner = createNativeRunner({
      states: [
        prState({
          isInMergeQueue: true,
          mergeQueueEntry: QUEUE_ENTRY,
        }),
      ],
    });
    await expect(
      runCli(['prove-receipt', '14359', HEAD], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
        },
        runner,
        write: vi.fn(),
      })
    ).resolves.toMatchObject({ ok: true, state: { queued: true } });
    expect(invokedNativeMutation(runner)).toBe(false);
    expect(invokedMutationActorCheck(runner)).toBe(false);
  });

  it('keeps every bounded receipt read when fixtures zero the CLI poll delay', async () => {
    const runner = createNativeRunner({
      states: Array.from({ length: 6 }, () => prState()),
    });
    const requestedDelays = [];
    const realSetTimeout = globalThis.setTimeout;
    const timer = vi.spyOn(globalThis, 'setTimeout').mockImplementation((callback, delay, ...args) => {
      requestedDelays.push(delay);
      return realSetTimeout(callback, 0, ...args);
    });
    try {
      await expect(
      runCli(['prove-receipt', '14359', HEAD], {
        env: {
          MERGE_QUEUE_BACKEND: 'native',
          GITHUB_REPOSITORY: REPOSITORY,
          MERGE_QUEUE_POSTCONDITION_DELAY_MS: '0',
        },
        runner,
        write: vi.fn(),
      })
    ).resolves.toMatchObject({ ok: false, attempts: 6 });
      expect(invokedNativeMutation(runner)).toBe(false);
      expect(requestedDelays).toEqual([0, 0, 0, 0, 0]);
    } finally {
      timer.mockRestore();
    }
  });

  it.each(['-1', '1.5', 'soon'])(
    'rejects malformed MERGE_QUEUE_POSTCONDITION_DELAY_MS=%s before reading state',
    async delay => {
      const runner = createNativeRunner({ states: [prState()] });
      await expect(
        runCli(['prove-receipt', '14359', HEAD], {
          env: {
            MERGE_QUEUE_BACKEND: 'native',
            GITHUB_REPOSITORY: REPOSITORY,
            MERGE_QUEUE_POSTCONDITION_DELAY_MS: delay,
          },
          runner,
          write: vi.fn(),
        })
      ).rejects.toMatchObject({ code: 'invalid_postcondition_delay' });
      expect(runner).not.toHaveBeenCalled();
    }
  );
});

describe('authoritative native state listing', () => {
  it('keys state by PR number and does not infer membership from labels', async () => {
    const queued = prState({
      number: 99,
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
    });
    const runner = createNativeRunner({ states: [queued] });
    await expect(
      listPullRequestQueueStates(nativeOptions(runner))
    ).resolves.toMatchObject({
      99: { backend: 'native', queued: true, id: PR_ID },
    });
  });

  it('reads exact-target queue state for one PR instead of the whole fleet', async () => {
    const queued = prState({
      number: 16909,
      isInMergeQueue: true,
      mergeQueueEntry: QUEUE_ENTRY,
    });
    const runner = createNativeRunner({ states: [queued] });
    await expect(
      listPullRequestQueueStates({
        ...nativeOptions(runner),
        exactPullRequestNumber: 16909,
      })
    ).resolves.toMatchObject({
      16909: { backend: 'native', queued: true, number: 16909 },
    });
    const queries = runner.mock.calls.map(call => queryText(call[0]));
    expect(
      queries.some(query => query.includes('MergeQueuePullRequestState'))
    ).toBe(true);
    expect(
      queries.some(query =>
        query.includes('mergeQueueEntry { id state position enqueuedAt }')
      )
    ).toBe(true);
    expect(
      queries.some(query => query.includes('MergeQueueOpenPullRequestStates'))
    ).toBe(false);
  });
});

describe('canonical current-entry ownership and event ordering', () => {
  const observedAt = Date.parse('2026-07-15T00:00:02Z');
  const payload = () =>
    canonicalMembership(
      prState({ isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY })
    );
  const prove = (value, now = () => observedAt) =>
    proveCanonicalMembership({
      ...nativeOptions(() => Promise.resolve(ok(value))),
      expectedHeadOid: HEAD,
      expectedEntryId: ENTRY_ID,
      now,
    });

  it('reports a stale removal identity without certifying current membership', async () => {
    const value = payload();
    value.data.repository.pullRequest.timelineItems.nodes[0] = {
      __typename: 'RemovedFromMergeQueueEvent',
      id: 'removed-old-entry',
      createdAt: '2026-07-14T00:00:00Z',
      actor: { __typename: 'User', login: 'itstimwhite' },
    };
    const runner = vi.fn(async args => {
      expect(queryText(args)).toContain(
        '... on RemovedFromMergeQueueEvent{id createdAt actor{__typename login}}'
      );
      return ok(value);
    });
    await expect(proveCanonicalMembership({
      ...nativeOptions(runner), expectedHeadOid: HEAD,
      expectedEntryId: ENTRY_ID, now: () => observedAt,
    })).rejects.toMatchObject({
      code: 'noncanonical_queue_membership',
      details: { membershipEvidence: {
        eventId: 'removed-old-entry', eventType: 'RemovedFromMergeQueueEvent',
        createdAt: '2026-07-14T00:00:00Z', eventActorLogin: 'itstimwhite',
        failedPredicates: expect.arrayContaining(['addedEvent', 'eventNotBeforeEntry']),
      } },
    });
  });

  it.each([
    '2026-07-15T00:00:00Z',
    '2026-07-15T00:00:01Z',
    '2026-07-15T00:00:02Z',
  ])('accepts canonical current ownership with independently created event %s', async createdAt => {
    const value = payload();
    value.data.repository.pullRequest.timelineItems.nodes[0].createdAt =
      createdAt;
    await expect(prove(value)).resolves.toMatchObject({
      entryId: ENTRY_ID,
      eventId: 'event-current',
    });
  });

  it('captures observation time after the read completes', async () => {
    let completed = false;
    const value = payload();
    value.data.repository.pullRequest.timelineItems.nodes[0].createdAt =
      '2026-07-15T00:00:01Z';
    await expect(
      proveCanonicalMembership({
        ...nativeOptions(async () => {
          completed = true;
          return ok(value);
        }),
        expectedHeadOid: HEAD,
        expectedEntryId: ENTRY_ID,
        now: () => {
          expect(completed).toBe(true);
          return observedAt;
        },
      })
    ).resolves.toMatchObject({ entryId: ENTRY_ID });
  });

  it.each([
    ['old-episode', 'eventNotBeforeEntry'],
    ['malformed-event', 'eventTimestamp'],
    ['wrong-owner', 'entryBotLogin'],
    ['wrong-owner-type', 'entryBotType'],
    ['wrong-event-actor', 'eventBotLogin'],
    ['wrong-event-type', 'eventBotType'],
    ['wrong-enqueuer', 'eventEnqueuer'],
    ['removed', 'addedEvent'],
    ['missing', 'singleEvent'],
    ['replacement', 'currentEntry'],
    ['head', 'eligibleHead'],
  ])('rejects %s with exact failed predicate %s', async (change, predicate) => {
    const value = payload();
    const pr = value.data.repository.pullRequest;
    const event = pr.timelineItems.nodes[0];
    // Each actor/entry counterexample also has a valid +1s event timestamp.
    event.createdAt = '2026-07-15T00:00:01Z';
    if (change === 'old-episode') event.createdAt = '2026-07-14T23:59:59Z';
    if (change === 'future-event') event.createdAt = '2026-07-15T00:00:03Z';
    if (change === 'malformed-event') event.createdAt = 'not-a-time';
    if (change === 'future-entry')
      pr.mergeQueueEntry.enqueuedAt = '2026-07-15T00:00:03Z';
    if (change === 'wrong-owner')
      pr.mergeQueueEntry.enqueuer.login = 'other-bot';
    if (change === 'wrong-owner-type')
      pr.mergeQueueEntry.enqueuer.__typename = 'User';
    if (change === 'wrong-event-actor') event.actor.login = 'other-bot';
    if (change === 'wrong-event-type') event.actor.__typename = 'User';
    if (change === 'wrong-enqueuer') event.enqueuer.login = 'itstimwhite';
    if (change === 'removed') event.__typename = 'RemovedFromMergeQueueEvent';
    if (change === 'missing') pr.timelineItems.nodes = [];
    if (change === 'replacement') pr.mergeQueueEntry.id = 'replacement-entry';
    if (change === 'head') pr.headRefOid = OTHER_HEAD;
    await expect(
      prove(value, () => (change === 'invalid-observation' ? NaN : observedAt))
    ).rejects.toMatchObject({
      details: {
        membershipEvidence: {
          failedPredicates: expect.arrayContaining([predicate]),
        },
      },
    });
  });

  it.each([
    0, 1000,
  ])('observes future timestamps without adding a delivery veto (offset=%s)', async offset => {
    const value = payload();
    value.data.repository.pullRequest.mergeQueueEntry.enqueuedAt =
      '2026-07-15T00:00:03Z';
    value.data.repository.pullRequest.timelineItems.nodes[0].createdAt =
      new Date(observedAt + 1000 + offset).toISOString();
    const observe = vi.fn();
    await expect(
      proveCanonicalMembership({
        ...nativeOptions(async () => ok(value)),
        expectedHeadOid: HEAD,
        expectedEntryId: ENTRY_ID,
        now: () => observedAt,
        observe,
      })
    ).resolves.toMatchObject({ entryId: ENTRY_ID });
    expect(observe).toHaveBeenCalledWith(
      expect.objectContaining({
        schema: 'jovie-canonical-membership-observation/v1',
        failedPredicates: [],
        observationIssues: ['entryNotFuture', 'eventNotFuture'],
      })
    );
  });
  it('invalid observation clock and failed observation sink cannot veto admission', async () => {
    const observe = vi.fn(() => {
      throw new Error('sink unavailable');
    });
    await expect(
      proveCanonicalMembership({
        ...nativeOptions(async () => ok(payload())),
        expectedHeadOid: HEAD,
        expectedEntryId: ENTRY_ID,
        now: () => NaN,
        observe,
      })
    ).resolves.toMatchObject({ entryId: ENTRY_ID });
    expect(observe).toHaveBeenCalledWith(
      expect.objectContaining({
        failedPredicates: [],
        observedAt: null,
        observationIssues: expect.arrayContaining(['observedTimestamp']),
      })
    );
  });

  it('does not treat equal-second timestamps as proof of a particular operation', async () => {
    const value = payload();
    value.data.repository.pullRequest.timelineItems.nodes[0].id =
      'opaque-event-not-an-entry-id';
    // API has no event-to-entry key; direct current entry identity is authority.
    await expect(prove(value)).resolves.toMatchObject({ entryId: ENTRY_ID });
    value.data.repository.pullRequest.mergeQueueEntry.id =
      'different-current-entry';
    await expect(prove(value)).rejects.toMatchObject({
      code: 'queue_membership_changed',
    });
  });

  it('formats bounded raw predicate fields without body, credentials or API payload', async () => {
    const value = payload();
    Object.assign(value.data.repository.pullRequest, {
      body: 'BODY_SECRET',
      title: 'TITLE_SECRET',
      token: 'TOKEN_SECRET',
    });
    value.data.repository.pullRequest.timelineItems.nodes[0].actor.login =
      'x'.repeat(1000);
    let failure;
    try {
      await prove(value);
    } catch (error) {
      failure = error;
    }
    const output = formatBackendFailure(failure);
    expect(output).toContain('eventBotLogin');
    expect(output).toContain('jovie-canonical-membership-failure/v1');
    expect(output).not.toMatch(/BODY_SECRET|TITLE_SECRET|TOKEN_SECRET/);
    const receipt = JSON.parse(output.trim().split('\n')[1]);
    expect(receipt.eventActorLogin).toHaveLength(256);
    expect(receipt).toMatchObject({
      expectedHead: HEAD,
      expectedEntryId: ENTRY_ID,
      entryId: ENTRY_ID,
      enqueuedAt: QUEUE_ENTRY.enqueuedAt,
      createdAt: QUEUE_ENTRY.enqueuedAt,
      observedAt,
    });
    expect(
      formatBackendFailure(
        Object.assign(new Error('ordinary failure'), {
          details: { token: 'TOKEN_SECRET' },
        })
      )
    ).toBe('merge-queue-backend: ordinary failure\n');
  });
});

it('real prove-admission CLI emits only the sanitized failed-predicate receipt', () => {
  const directory = mkdtempSync(join(tmpdir(), 'membership-failure-cli-'));
  const value = canonicalMembership(
    prState({ isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY })
  );
  value.data.repository.pullRequest.timelineItems.nodes[0].createdAt =
    '2026-07-14T23:59:59Z';
  Object.assign(value.data.repository.pullRequest, {
    body: 'BODY_SECRET',
    token: 'TOKEN_SECRET',
  });
  writeFileSync(join(directory, 'payload.json'), JSON.stringify(value));
  writeFileSync(
    join(directory, 'gh'),
    '#!/bin/sh\ncat "$MEMBERSHIP_TEST_PAYLOAD"\n'
  );
  chmodSync(join(directory, 'gh'), 0o755);
  try {
    const result = spawnSync(
      process.execPath,
      [
        resolve(REPO_ROOT, 'scripts/merge-queue-backend.mjs'),
        'prove-admission',
        '14359',
        HEAD,
        ENTRY_ID,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${directory}:${process.env.PATH}`,
          MEMBERSHIP_TEST_PAYLOAD: join(directory, 'payload.json'),
          MERGE_QUEUE_BACKEND: 'native',
          REPO: REPOSITORY,
        },
      }
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    const receipt = JSON.parse(result.stderr.trim().split('\n')[1]);
    expect(receipt.failedPredicates).toEqual(['eventNotBeforeEntry']);
    expect(receipt.predicates.currentEntry).toBe(true);
    expect(result.stderr).not.toMatch(/BODY_SECRET|TOKEN_SECRET/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('same-head re-enrollment after a failed-checks ejection (JOV-6620)', () => {
  const REMOVED = { __typename: 'RemovedFromMergeQueueEvent', reason: 'failed_checks' };

  it('detects an ejection with no later head change', () => {
    expect(ejectedWithoutRepair([])).toBe(false);
    expect(ejectedWithoutRepair([{ __typename: 'PullRequestCommit' }, REMOVED])).toBe(true);
    expect(ejectedWithoutRepair([REMOVED, { __typename: 'HeadRefForcePushedEvent' }])).toBe(false);
    expect(ejectedWithoutRepair([REMOVED, { __typename: 'PullRequestCommit' }])).toBe(false);
    expect(
      ejectedWithoutRepair([{ __typename: 'RemovedFromMergeQueueEvent', reason: 'dequeued' }])
    ).toBe(false);
    expect(() => ejectedWithoutRepair(null)).toThrow(/not an array/);
  });

  it('refuses to re-enroll the rejected head and never calls the mutation', async () => {
    const runner = createNativeRunner({ states: [prState()], ejectionTimeline: [REMOVED] });
    await expect(enroll(runner)).rejects.toMatchObject({ code: 'ejected_same_head' });
    expect(invokedEnrollment(runner)).toBe(false);
  });

  it('enrolls again after a repair push', async () => {
    const runner = createNativeRunner({
      states: [prState(), prState({ isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY })],
      ejectionTimeline: [REMOVED, { __typename: 'HeadRefForcePushedEvent' }],
    });
    await expect(enroll(runner)).resolves.toMatchObject({ changed: true });
  });

  it('allows an explicit flake rerun receipt at the same head', async () => {
    const runner = createNativeRunner({
      states: [prState(), prState({ isInMergeQueue: true, mergeQueueEntry: QUEUE_ENTRY })],
      ejectionTimeline: [REMOVED],
    });
    await expect(
      enroll(runner, { flakeRerunReceipt: 'https://github.com/JovieInc/Jovie/actions/runs/1' })
    ).resolves.toMatchObject({ changed: true });
  });

  it('check-reenroll CLI refuses a rejected head and passes a repaired one', async () => {
    const blocked = createNativeRunner({ ejectionTimeline: [REMOVED] });
    await expect(
      runCli(['check-reenroll', '14359'], { env: {}, runner: blocked, write: () => {} })
    ).rejects.toMatchObject({ code: 'ejected_same_head' });
    const repaired = createNativeRunner({
      ejectionTimeline: [REMOVED, { __typename: 'PullRequestCommit' }],
    });
    await expect(
      runCli(['check-reenroll', '14359'], { env: {}, runner: repaired, write: () => {} })
    ).resolves.toMatchObject({ reenrollable: true });
  });
});
