import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { stackApi } from './github-stack-api-fake.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
export const workflow = load(
  readFileSync('.github/workflows/merge-queue-green-enroll.yml', 'utf8')
);
export const script = workflow.jobs.enroll.steps.find(step => step.with?.script)
  .with.script;
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const run = new AsyncFunction(
  'github',
  'context',
  'core',
  'process',
  'require',
  script
);

export const sha = 'a'.repeat(40);
export const mainSha = 'c'.repeat(40);
const requiredContexts = [
  'PR Ready',
  'Migration Guard',
  'Fork PR Gate',
  'PR Size Guard',
  'Company guards',
];
export const sourceRules = [
  {
    type: 'required_status_checks',
    parameters: {
      required_status_checks: requiredContexts.map(context =>
        context === 'Fork PR Gate'
          ? { context }
          : { context, integration_id: 15368 }
      ),
    },
  },
];
export const greenSourceChecks = [
  ...requiredContexts
    .filter(name => name !== 'Fork PR Gate')
    .map((name, index) => ({
      __typename: 'CheckRun',
      databaseId: index + 1,
      name,
      status: 'COMPLETED',
      conclusion: 'SUCCESS',
      startedAt: '2026-11-14T03:37:00Z',
      completedAt: '2026-11-14T03:48:00Z',
      checkSuite: { app: { databaseId: 15368 } },
    })),
  {
    __typename: 'StatusContext',
    id: 'ForkGate',
    context: 'Fork PR Gate',
    state: 'SUCCESS',
    createdAt: '2026-11-14T03:37:00Z',
    updatedAt: '2026-11-14T03:37:00Z',
  },
];
const optionalCancellation = {
  ...greenSourceChecks[0],
  databaseId: 10,
  name: 'Fleet Rules Evidence',
  conclusion: 'CANCELLED',
};
export const candidate = number => ({
  number,
  draft: false,
  head: { sha, repo: { full_name: 'JovieInc/Jovie' } },
  labels: [],
});
export const current = number => ({
  id: `PR_${number}`,
  number,
  state: 'OPEN',
  baseRefName: 'main',
  headRefOid: sha,
  isDraft: false,
  isInMergeQueue: false,
  isCrossRepository: false,
  mergeStateStatus: 'CLEAN',
  mergeable: 'MERGEABLE',
  labels: { pageInfo: { hasNextPage: false }, nodes: [] },
  commits: { nodes: [{ commit: { committedDate: '2026-10-02T12:00:00Z' } }] },
  timelineItems: { nodes: [] },
});
export const blockedGreen = (extra = {}) => ({
  1: { mergeStateStatus: 'BLOCKED', ...extra },
});
export const requiredGreenWake = {
  eventName: 'workflow_run',
  payload: {
    workflow_run: {
      event: 'pull_request',
      conclusion: 'success',
      head_sha: sha,
      head_branch: 'codex/jov-8817',
      pull_requests: [{ number: 1 }],
    },
  },
};
export async function withFetch(run) {
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (...args) => {
    if (String(args[0]).includes('/check-runs?check_name=Homepage'))
      return Response.json({ check_runs: [] });
    calls.push(args);
    return new Response(null, { status: 204 });
  };
  try {
    return { result: await run(), calls };
  } finally {
    globalThis.fetch = previous;
  }
}
export const [paginatedReady, ...paginatedOtherRequired] = greenSourceChecks;
export const fullFirstPage = [
  ...greenSourceChecks,
  ...Array.from({ length: 100 - greenSourceChecks.length }, (_, index) => ({
    ...paginatedReady,
    databaseId: 1000 + index,
    name: `Optional check ${index}`,
  })),
];
export const laterReady = {
  ...paginatedReady,
  databaseId: 2000,
  startedAt: '2026-11-14T03:49:00Z',
  completedAt: '2026-11-14T03:50:00Z',
};
/** @param {{ totalCount?: number, endCursor?: string | null, pageInfo?: null }} options */
export function sourcePage(nodes, options = {}) {
  const { totalCount = 101, endCursor = null, ...overrides } = options;
  return {
    oid: sha,
    statusCheckRollup: {
      contexts: {
        nodes,
        totalCount,
        pageInfo: { hasNextPage: endCursor !== null, endCursor },
        ...overrides,
      },
    },
  };
}
export async function paginatedBlockedWake(readPage, options = {}) {
  const cursors = [];
  const { result, calls } = await withFetch(() =>
    fixture({
      ...requiredGreenWake,
      env: { RECHECK_TOKEN: 'ghs_test' },
      overrides: blockedGreen(),
      readSourceEvidence: after => {
        cursors.push(after);
        return readPage(after);
      },
      ...options,
    })
  );
  return { result, calls, cursors };
}

export function healthyAdmissionResources() {
  const bucket = {
    remaining: 500,
    reset: Math.floor(Date.now() / 1000) + 3600,
  };
  return JSON.stringify({ core: bucket, graphql: bucket });
}
export async function fixture(
  /** @type {any} */ {
    roster = [candidate(1)],
    overrides = {},
    dry = false,
    failRead = false,
    failMutation = false,
    statuses = [],
    mutationError = undefined,
    stackNumber = undefined,
    unstackStatus = 204,
    readPark = undefined,
    failureReceipt = '',
    admissionRecoveryReceipt = '',
    currentMainSha = mainSha,
    eventName = 'workflow_dispatch',
    payload = {},
    associatedPages,
    beforeStatusResponse,
    labelRemovalError,
    afterStatusWrite,
    // Jump ledger (formal model queue-jump-budget): statuses per commit, main's
    // commits inside the window, and the commits just before it.
    statusesByRef,
    mainCommitsInWindow = [],
    mainCommitsBeforeWindow = [],
    ledgerTruncated = false,
    readCurrentSnapshot,
    effectSink,
    env = {},
    queueEntries = [],
    queuePages,
    laneSnapshot = { open: [], closed: [] },
    files = [{ filename: 'apps/web/page.tsx' }],
    issueComments = [],
    pullReviews = [],
    requiredRules = sourceRules,
    readSourceEvidence = () => ({
      oid: sha,
      statusCheckRollup: {
        state: 'FAILURE',
        contexts: {
          nodes: [...greenSourceChecks, optionalCancellation],
          totalCount: greenSourceChecks.length + 1,
          pageInfo: { hasNextPage: false },
        },
      },
    }),
  } = {}
) {
  const mutations = [];
  const reads = [];
  const warnings = [];
  const notices = [];
  const statusWrites = [];
  /** Statuses the fixture stored, newest first per ref (append-only, like GitHub). */
  const storedStatuses = [];
  const inventories = [];
  const gets = [];
  const mainReads = [];
  const labelRemovals = [];
  const unstacks = [];
  const stack = { number: stackNumber, unstackStatus, unstacks };
  const queueReads = [];
  const laneReads = [];
  const effects = {
    labelRemovals,
    unstacks,
    queueReads,
    laneReads,
    mainReads,
    reads,
    mutations,
    warnings,
    notices,
    statusWrites,
    inventories,
    gets,
  };
  if (effectSink) Object.assign(effectSink, effects);
  const github = {
    constructor: function () {
      return github;
    },
    rest: {
      git: {
        getRef: async params => {
          mainReads.push(params.ref);
          assert.deepEqual(params, {
            owner: 'JovieInc',
            repo: 'Jovie',
            ref: 'heads/main',
          });
          return { data: { object: { sha: currentMainSha } } };
        },
      },
      pulls: {
        list: Symbol('pulls.list'),
        listFiles: Symbol('pulls.listFiles'),
        listReviews: Symbol('pulls.listReviews'),
        get: async params => {
          gets.push(params.pull_number);
          return {
            data: {
              ...candidate(params.pull_number),
              state: 'open',
              base: { ref: 'main' },
            },
          };
        },
      },
      issues: {
        listComments: Symbol('issues.listComments'),
        removeLabel: async params => {
          labelRemovals.push(params);
          if (labelRemovalError) throw labelRemovalError;
          return {};
        },
      },
      repos: {
        listPullRequestsAssociatedWithCommit: Symbol('associated'),
        listCommitStatusesForRef: Symbol('statuses.list'),
        createCommitStatus: async receipt => {
          statusWrites.push(receipt);
          const data = {
            id: 10_000 + statusWrites.length,
            created_at: new Date().toISOString(),
            context: receipt.context,
            description: receipt.description,
            state: receipt.state,
          };
          storedStatuses.unshift({ ref: receipt.sha, data });
          if (afterStatusWrite) {
            await afterStatusWrite(receipt, {
              store: (ref, status) =>
                storedStatuses.unshift({ ref, data: status }),
            });
          }
          return { data };
        },
      },
    },
    paginate: async (endpoint, params) => {
      if (endpoint === 'GET /repos/{owner}/{repo}/rules/branches/{branch}') {
        assert.equal(params.branch, 'main');
        return requiredRules;
      }
      if (endpoint === github.rest.pulls.listFiles) return files;
      if (endpoint === github.rest.issues.listComments) return issueComments;
      if (endpoint === github.rest.pulls.listReviews) return pullReviews;
      if (endpoint === github.rest.repos.listCommitStatusesForRef) {
        if (beforeStatusResponse) await beforeStatusResponse();
        const base = statusesByRef
          ? (statusesByRef[params.ref] ?? [])
          : statuses;
        const written = storedStatuses
          .filter(entry => entry.ref === params.ref)
          .map(entry => entry.data)
          .filter(status =>
            status.context.startsWith('jovie-compounding-jump')
          );
        return [...written, ...base];
      }
      inventories.push(endpoint);
      if (endpoint === github.rest.repos.listPullRequestsAssociatedWithCommit) {
        assert.deepEqual(params, {
          owner: 'JovieInc',
          repo: 'Jovie',
          commit_sha: sha,
          per_page: 100,
        });
        return associatedPages === undefined ? roster : associatedPages;
      }
      assert.equal(endpoint, github.rest.pulls.list);
      assert.deepEqual(params, {
        owner: 'JovieInc',
        repo: 'Jovie',
        state: 'open',
        base: 'main',
        per_page: 100,
      });
      return roster;
    },
    graphql: async (query, params) => {
      if (query.includes('query BlockedSourceChecks(')) {
        assert.equal(params.headSha, sha);
        return {
          repository: {
            ref: { branchProtectionRule: null },
            object: await readSourceEvidence(params.after),
          },
        };
      }
      if (query.includes('query ParkMarker(')) {
        const body = await readPark?.(params.number);
        return { repository: { pullRequest: { ...params, body } } };
      }
      if (query.includes('query JumpLedgerCommits(')) {
        // Newest first: the hour's commits, then the ones before the window.
        const fresh = new Date().toISOString();
        const entry = oid => ({ oid, committedDate: fresh });
        const inWindow = mainCommitsInWindow.map(c => entry(c.sha));
        if (ledgerTruncated) {
          inWindow.push(
            ...Array.from({ length: 101 }, (_, i) => entry(`pad${i}`))
          );
        }
        return {
          repository: {
            ref: {
              target: {
                oid: currentMainSha,
                recent: {
                  nodes: [
                    ...inWindow,
                    ...mainCommitsBeforeWindow.map(c => ({
                      oid: c.sha,
                      committedDate: '2000-01-01T00:00:00Z',
                    })),
                  ].slice(0, 111),
                },
              },
            },
          },
        };
      }
      if (query.includes('mergeQueue(branch')) {
        queueReads.push(params.after ?? null);
        if (!queuePages) {
          return {
            repository: { mergeQueue: { entries: { nodes: queueEntries } } },
          };
        }
        const index = Number(params.after ?? 0);
        const nodes = queuePages[index] ?? [];
        const hasNextPage = index + 1 < queuePages.length;
        return {
          repository: {
            mergeQueue: {
              entries: {
                pageInfo: {
                  hasNextPage,
                  endCursor: hasNextPage ? String(index + 1) : null,
                },
                nodes,
              },
            },
          },
        };
      }
      // JOV-17672 lane snapshot: open PRs, then PRs closed in the last 24h.
      const laneConnection = nodes => ({
        pageInfo: { hasNextPage: false, endCursor: null },
        nodes: structuredClone(nodes),
      });
      if (query.includes('pullRequests(states:OPEN')) {
        laneReads.push('open');
        return {
          repository: { pullRequests: laneConnection(laneSnapshot.open) },
        };
      }
      if (query.includes('search(query:$q')) {
        laneReads.push('closed');
        return { search: laneConnection(laneSnapshot.closed) };
      }
      if (query.includes('dequeuePullRequest')) {
        mutations.push({ ...params, dequeue: true });
        return { dequeuePullRequest: { clientMutationId: null } };
      }
      if (query.includes('enqueuePullRequest')) {
        mutations.push(
          query.includes('jump: true') ? { ...params, jump: true } : params
        );
        if (stack.number) {
          throw new Error(
            'Request failed due to following response errors:\n - This pull request is part of a stack and must be enqueued using the asynchronous merge REST API.'
          );
        }
        if (mutationError) throw mutationError;
        if (failMutation) throw new Error('head changed');
        return { enqueuePullRequest: { mergeQueueEntry: { position: 1 } } };
      }
      assert.ok(query.includes('pullRequest(number: $number)'));
      assert.ok(!query.includes('pullRequests('));
      assert.ok(query.includes('labels(first: 100)'));
      reads.push(params.number);
      if (failRead) throw new Error('Resource limits for this query exceeded');
      const snapshot = readCurrentSnapshot
        ? await readCurrentSnapshot(params.number, reads.length)
        : { ...current(params.number), ...overrides[params.number] };
      return { repository: { pullRequest: structuredClone(snapshot) } };
    },
  };
  const previousFetch = globalThis.fetch;
  if (stackNumber) globalThis.fetch = stackApi(stack);
  await run(
    github,
    { repo: { owner: 'JovieInc', repo: 'Jovie' }, eventName, payload },
    {
      info: line => {
        const [, rows] = /^enroll-receipts (.+)$/.exec(line) ?? [];
        if (rows) effects.receipts = JSON.parse(rows);
      },
      notice: message => notices.push(message),
      warning: message => warnings.push(message),
    },
    {
      env: {
        DRY_RUN: String(dry),
        GITHUB_WORKSPACE: process.cwd(),
        FAILURE_HOLD_RECEIPT: failureReceipt,
        ADMISSION_RECOVERY_RECEIPT: admissionRecoveryReceipt,
        MERGE_STATE_RETRY_MS: '0',
        ADMISSION_RESOURCES: healthyAdmissionResources(),
        GIT_FETCH_TOKEN: 'ghs_fixture',
        ...env,
      },
    },
    createRequire(import.meta.url)
  ).finally(() => {
    globalThis.fetch = previousFetch;
  });
  return effects;
}
