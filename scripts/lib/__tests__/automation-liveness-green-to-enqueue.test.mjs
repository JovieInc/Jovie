// Green-to-enqueue observer regression tests, split from
// automation-liveness.test.mjs (JOV-8788): that file's committed size budget
// never rises, so new coverage for this observer lands here.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  observeGreenToEnqueue,
  runLiveness as runLivenessImpl,
} from '../../automation-liveness.mjs';
import { livenessDecisions, loadRegistry } from '../automation-registry.mjs';
import {
  QUEUE_REMOVAL_REENROLL_MAX,
  queueRemovalHold,
} from '../green-enqueue-admission.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const registry = loadRegistry(repoRoot);
const NOW = Date.parse('2026-10-20T19:35:00Z');
const iso = minutesAgo => new Date(NOW - minutesAgo * 60_000).toISOString();

function runLiveness(options) {
  return runLivenessImpl({
    // Keep the suite off the network. Only the green-to-enqueue entry runs,
    // which never reads the git tip or the shared GitHub client.
    lsRemote: async () => null,
    ...options,
  });
}

function only(...ids) {
  const entries = registry.entries.filter(entry => ids.includes(entry.id));
  expect(entries.map(entry => entry.id).sort()).toEqual([...ids].sort());
  return { ...registry, entries };
}

function rowFor(report, id) {
  return report.results.find(row => row.id === id);
}

/** Fake network: URL substring -> JSON body (or a status number). */
function fakeFetch(routes) {
  return async input => {
    const url = String(input);
    const hit = Object.entries(routes).find(([key]) => url.includes(key));
    if (!hit) return new Response('{}', { status: 404 });
    const value = typeof hit[1] === 'function' ? hit[1](url) : hit[1];
    if (typeof value === 'number') return new Response('{}', { status: value });
    return new Response(JSON.stringify(value), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

describe('green-to-enqueue timing reads', () => {
  // JOV-8788: run 43163802915 filed green-enqueue-checks-unreadable while
  // the run's own budget sampler showed the shared-github-token REST budget
  // at 0/5000. A denied or exhausted Actions token on a per-head timing read
  // must not flip the whole observation unknown: retry once unauthenticated,
  // like the run-list observers (JOV-11677). A public read that also fails
  // keeps the observation red.
  const readyGreenPr = () => ({
    number: 1,
    isDraft: false,
    isInMergeQueue: false,
    mergeStateStatus: 'CLEAN',
    baseRefName: 'main',
    headRefOid: '1'.repeat(40),
    labels: { nodes: [], pageInfo: { hasNextPage: false } },
  });
  const timingRoutes = ready => ({
    '/graphql': {
      data: { repository: { pullRequests: { nodes: [ready] } } },
    },
    '/check-runs': {
      check_runs: [
        { name: 'PR Ready', conclusion: 'success', completed_at: iso(5) },
        {
          name: 'Migration Guard',
          conclusion: 'success',
          completed_at: iso(25),
        },
        { name: 'PR Size Guard', conclusion: 'success', completed_at: iso(30) },
      ],
    },
    '/status': {
      statuses: [
        {
          context: 'Fork PR Gate',
          state: 'success',
          created_at: iso(35),
        },
      ],
    },
  });
  const deniedTokenFetch = (network, deniedPath, alsoPublic = false) => {
    const authorizations = [];
    return {
      authorizations,
      fetchImpl: async (url, init) => {
        if (!String(url).includes(deniedPath)) return network(url, init);
        const authorization = new Headers(init.headers).get('authorization');
        authorizations.push(authorization);
        if (authorization || alsoPublic)
          return new Response(
            '{"message":"Resource not accessible by integration"}',
            { status: 403 }
          );
        return network(url, init);
      },
    };
  };

  it.each(['/check-runs', '/status'])(
    'recovers a denied Actions token on the per-head %s timing read',
    async deniedPath => {
      const network = fakeFetch(timingRoutes(readyGreenPr()));
      const { authorizations, fetchImpl } = deniedTokenFetch(
        network,
        deniedPath
      );
      const { report } = await runLiveness({
        registry: only('github:jovie:green-to-enqueue'),
        nowMs: NOW,
        token: 't',
        fetchImpl,
      });
      expect(authorizations).toEqual(['Bearer t', null]);
      const row = rowFor(report, 'github:jovie:green-to-enqueue');
      expect(row).toMatchObject({ status: 'fresh', ageMinutes: 5 });
      expect(row.reason).toContain('ready-green-unqueued=1[#1:5m]');
      expect(livenessDecisions(report)).toEqual([]);
    }
  );

  it('keeps a denied token red when the public timing read also fails', async () => {
    const network = fakeFetch(timingRoutes(readyGreenPr()));
    const { authorizations, fetchImpl } = deniedTokenFetch(
      network,
      '/check-runs',
      true
    );
    const { report } = await runLiveness({
      registry: only('github:jovie:green-to-enqueue'),
      nowMs: NOW,
      token: 't',
      fetchImpl,
    });
    expect(authorizations).toEqual(['Bearer t', null]);
    expect(rowFor(report, 'github:jovie:green-to-enqueue')).toMatchObject({
      status: 'unknown',
      reason: 'green-enqueue-checks-unreadable',
    });
    expect(livenessDecisions(report)[0].action).toBe('red');
  });
});

describe('queue-removal holds (JOV-8788)', () => {
  // 2026-11-14: #25253 sat ready, green, CLEAN and unqueued for 205 minutes
  // after its exact head had been removed from the merge queue three times
  // (two conflict-lane dequeues around a native ejection). The enroll
  // controller correctly refused to re-admit that unchanged head — the
  // bounded re-admission budget was spent, so only a new head from the PR's
  // owner re-enters the queue. The dead-man counted the PR as automation
  // silence and filed a false P0; it must report the hold instead.
  const removedPr = ({ removals, committedAgo = 240 }) => ({
    number: 1,
    isDraft: false,
    isInMergeQueue: false,
    mergeStateStatus: 'CLEAN',
    baseRefName: 'main',
    headRefOid: '1'.repeat(40),
    labels: { nodes: [], pageInfo: { hasNextPage: false } },
    commits: { nodes: [{ commit: { committedDate: iso(committedAgo) } }] },
    timelineItems: {
      nodes: removals.map(removal => ({
        createdAt: iso(removal.ago),
        actor: removal.actor,
      })),
    },
  });
  const bot = { __typename: 'Bot', login: 'jovie-bot[bot]' };
  const person = { __typename: 'User', login: 'itstimwhite' };
  const greenRoutes = pr => ({
    '/graphql': { data: { repository: { pullRequests: { nodes: [pr] } } } },
    '/check-runs': {
      check_runs: [
        { name: 'PR Ready', conclusion: 'success', completed_at: iso(205) },
        {
          name: 'Migration Guard',
          conclusion: 'success',
          completed_at: iso(205),
        },
        {
          name: 'PR Size Guard',
          conclusion: 'success',
          completed_at: iso(205),
        },
      ],
    },
    '/status': {
      statuses: [
        {
          context: 'Fork PR Gate',
          state: 'success',
          created_at: iso(205),
        },
      ],
    },
  });
  const observe = async pr => {
    const { report } = await runLiveness({
      registry: only('github:jovie:green-to-enqueue'),
      nowMs: NOW,
      token: 't',
      fetchImpl: fakeFetch(greenRoutes(pr)),
    });
    return {
      row: rowFor(report, 'github:jovie:green-to-enqueue'),
      decisions: livenessDecisions(report),
    };
  };

  it('reports a re-enroll-exhausted head as removal-held, not automation silence', async () => {
    const { row, decisions } = await observe(
      removedPr({
        removals: [
          { ago: 200, actor: bot },
          { ago: 150, actor: bot },
          { ago: 100, actor: bot },
        ],
      })
    );
    expect(row.status).toBe('fresh');
    expect(row.reason).toContain('ready-green-unqueued=0[]');
    expect(row.reason).toContain('removal-held=1[#1]');
    expect(decisions).toEqual([]);
  });

  it('still counts a head inside the bounded re-admission budget', async () => {
    const { row, decisions } = await observe(
      removedPr({
        removals: [
          { ago: 150, actor: bot },
          { ago: 100, actor: bot },
        ],
      })
    );
    expect(row.status).toBe('stale');
    expect(row.reason).toContain('ready-green-unqueued=1[#1:205m]');
    expect(row.reason).toContain('removal-held=0[]');
    expect(decisions[0].action).toBe('red');
  });

  it('never counts a head a person dequeued', async () => {
    const { row, decisions } = await observe(
      removedPr({ removals: [{ ago: 100, actor: person }] })
    );
    expect(row.status).toBe('fresh');
    expect(row.reason).toContain('removal-held=1[#1]');
    expect(decisions).toEqual([]);
  });

  it('counts the head again once a new commit follows the removal', async () => {
    // The removal predates the head commit, so the exact head being watched
    // has spent none of its re-admission budget: it still counts as waiting.
    const { row } = await observe(
      removedPr({ removals: [{ ago: 300, actor: bot }] })
    );
    expect(row.status).toBe('stale');
    expect(row.reason).toContain('ready-green-unqueued=1[#1:205m]');
    expect(row.reason).toContain('removal-held=0[]');
  });

  it('keeps QUEUE_REMOVAL_REENROLL_MAX equal to the enroll controller budget', () => {
    const workflow = readFileSync(
      resolve(repoRoot, '.github/workflows/merge-queue-green-enroll.yml'),
      'utf8'
    );
    const inline = /const REENROLL_MAX_REMOVALS = (\d+),/.exec(workflow);
    expect(inline).not.toBeNull();
    expect(Number(inline[1])).toBe(QUEUE_REMOVAL_REENROLL_MAX);
  });
});

describe('green-to-enqueue bounded roster reads', () => {
  const receipt = registry.entries.find(
    entry => entry.id === 'github:jovie:green-to-enqueue'
  ).receipt;
  const bot = { __typename: 'Bot', login: 'automation[bot]' };
  const person = { __typename: 'User', login: 'fixture-reviewer' };
  const labelPage = (names, hasNextPage = false) => ({
    nodes: names.map(name => ({ name })),
    pageInfo: { hasNextPage },
  });
  const item = (number, overrides = {}) => ({
    id: `PR_fixture_${number}`,
    number,
    state: 'OPEN',
    isDraft: false,
    isInMergeQueue: false,
    mergeStateStatus: 'CLEAN',
    baseRefName: 'main',
    headRefOid: String(number).repeat(40),
    updatedAt: iso(5),
    labels: labelPage([]),
    commits: { nodes: [{ commit: { committedDate: iso(20) } }] },
    timelineItems: { nodes: [] },
    ...overrides,
  });
  const removals = (...nodes) => ({ timelineItems: { nodes } });
  const removal = (ago, actor = bot) => ({ createdAt: iso(ago), actor });
  const regularLabels = Array.from(
    { length: 8 },
    (_, index) => `label-${index}`
  );
  const json = body => new Response(JSON.stringify(body), { status: 200 });
  const roster = nodes =>
    json({ data: { repository: { pullRequests: { nodes } } } });
  const overflow = nodes => json({ data: { nodes } });
  const observe = fetchImpl =>
    observeGreenToEnqueue(receipt, { fetchImpl, token: 'test', nowMs: NOW });
  const untilAbort = signal =>
    signal.aborted
      ? Promise.reject(signal.reason)
      : new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          })
        );

  it('certifies held and draft heads within the existing deadline when a deep roster read would time out', async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const { query } = JSON.parse(init.body);
      if (/labels\(first:100\)|timelineItems\(last:100/.test(query))
        return untilAbort(init.signal);
      expect(query).toContain('labels(first:8)');
      expect(query).toContain('timelineItems(last:3,');
      return roster([
        item(1, { labels: labelPage(['lane-fix-red']) }),
        item(2, { isDraft: true }),
        item(3, removals(removal(30), removal(12, person))),
      ]);
    });
    expect(await observe(fetchImpl)).toMatchObject({
      ok: true,
      reason:
        'ready-green-unqueued=0[];draft-green=1[#2];defect-held=0[];label-held=1[#1];removal-held=1[#3]',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  const truncated = (number, overrides = {}) =>
    item(number, { labels: labelPage(regularLabels, true), ...overrides });

  it('hydrates candidate label pages in one pinned batch and catches holds past the preview', async () => {
    const fetchImpl = vi.fn(async (_url, init) => {
      const { query, variables } = JSON.parse(init.body);
      if (query.includes('GreenEnqueueRoster'))
        return roster([
          truncated(1),
          truncated(2),
          truncated(3, { isDraft: true }),
          truncated(4, { isInMergeQueue: true }),
        ]);
      expect(query).toContain('labels(first:100)');
      expect(variables).toEqual({ ids: ['PR_fixture_1', 'PR_fixture_2'] });
      return overflow([
        item(2, { labels: labelPage([...regularLabels, 'QUEUE-POISON']) }),
        item(1, { labels: labelPage([...regularLabels, 'lane-fix-red']) }),
      ]);
    });
    const observed = await observe(fetchImpl);
    expect(observed).toMatchObject({ ok: true });
    expect(observed.reason).toContain('label-held=2[#1,#2]');
    expect(observed.reason).toContain('draft-green=1[#3]');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['empty or inaccessible node', null],
    ['changed SHA', item(1, { headRefOid: '9'.repeat(40) })],
    ['changed readiness', item(1, { isDraft: true })],
    ['changed update timestamp', item(1, { updatedAt: iso(1) })],
    ['incomplete 100-label read', truncated(1)],
    ['malformed label node', item(1, { labels: labelPage([null]) })],
  ])('keeps an unreadable overflow red: %s', async (_case, node) => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(roster([truncated(1)]))
      .mockResolvedValueOnce(overflow([node]));
    expect(await observe(fetchImpl)).toEqual({
      ok: false,
      reason: 'green-enqueue-labels-unreadable',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('rejects partial GraphQL overflow data with errors', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(roster([truncated(1)]))
      .mockResolvedValueOnce(
        json({ errors: [{ type: 'FORBIDDEN' }], data: { nodes: [item(1)] } })
      );
    expect(await observe(fetchImpl)).toEqual({
      ok: false,
      reason: 'green-enqueue-unreadable',
    });
  });

  it('defers an explicitly quota-limited overflow read', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(roster([truncated(1)]))
      .mockResolvedValueOnce(json({ errors: [{ type: 'RATE_LIMITED' }] }));
    expect(await observe(fetchImpl)).toMatchObject({
      ok: false,
      reason: 'github-quota-deferred',
      quotaEvidence: { status: 200, credentialLeg: 'authenticated' },
    });
  });

  it('expires roster and overflow under one ten-second platform deadline', async () => {
    const nativeTimeout = AbortSignal.timeout;
    const deadline = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementation(() => nativeTimeout(30));
    try {
      const fetchImpl = vi
        .fn()
        .mockResolvedValueOnce(roster([truncated(1)]))
        .mockImplementationOnce((_url, init) => untilAbort(init.signal));
      expect(await observe(fetchImpl)).toEqual({
        ok: false,
        reason: 'green-enqueue-timeout',
      });
      expect(deadline).toHaveBeenCalledExactlyOnceWith(10_000);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      const signal = fetchImpl.mock.calls[0][1].signal;
      expect(fetchImpl.mock.calls[1][1].signal).toBe(signal);
      expect(signal.reason.name).toBe('TimeoutError');
    } finally {
      deadline.mockRestore();
    }
  });

  it.each([
    ['AbortError', 'green-enqueue-timeout'],
    ['TimeoutError', 'green-enqueue-timeout'],
    ['TypeError', 'green-enqueue-transport'],
  ])('classifies a client-side %s', async (name, reason) => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValue(new DOMException('fixture', name));
    expect(await observe(fetchImpl)).toEqual({ ok: false, reason });
  });

  it.each([
    [
      'older human removal superseded by a bot',
      [removal(15, person), removal(10)],
      false,
    ],
    [
      'newest human removal on the current head',
      [removal(30), removal(10, person)],
      true,
    ],
    [
      'third removal on the current head',
      [removal(18), removal(13), removal(9)],
      true,
    ],
    [
      'third historical removal on a different head',
      [removal(30), removal(13), removal(9)],
      false,
    ],
  ])(
    'preserves chronology with the latest removal window: %s',
    (_case, events, held) => {
      expect(queueRemovalHold(item(1, removals(...events)))).toBe(held);
    }
  );
});
