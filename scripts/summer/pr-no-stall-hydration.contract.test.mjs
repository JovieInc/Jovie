import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { main } from './pr-no-stall.mjs';
import {
  MAX_GITHUB_READS,
  MERGEABLE_PROBE_BATCH_SIZE,
} from './pr-no-stall-list.mjs';

const NOW = Date.parse('2026-11-20T20:00:00Z');
const GREEN_ROLLUP = [
  { name: 'PR Ready', status: 'COMPLETED', conclusion: 'SUCCESS' },
  { name: 'Source Validation', status: 'COMPLETED', conclusion: 'SUCCESS' },
];

/**
 * Production-shaped list node (omits computed `mergeable`, `mergeStateStatus`,
 * and `statusCheckRollup` just like `OPEN_PULLS_QUERY`).
 * @param {number} number
 * @param {string} updatedAt
 * @param {string[]} labels
 */
function listNode(number, updatedAt, labels) {
  return {
    number,
    title: `pr-${number}`,
    isDraft: false,
    headRefName: `cursor/pr-${number}`,
    updatedAt,
    labels: {
      nodes: labels.map(name => ({ name })),
      pageInfo: { hasNextPage: false },
    },
    autoMergeRequest: null,
  };
}

/**
 * @param {any[]} nodes
 * @param {Record<number, { mergeable: string, mergeStateStatus?: string, statusCheckRollup?: any[] }>} prState
 * @param {{ failProbe?: boolean }} [opts]
 */
function runProductionShapedSweep(nodes, prState, opts = {}) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {string[]} */
  const probeQueries = [];

  /** @param {string} cmd @param {string[]} args */
  const run = (cmd, args) => {
    calls.push([cmd, ...args]);
    if (args[0] === 'api' && args[1] === 'graphql') {
      const queryArg = args.find(arg => arg.startsWith('query=')) ?? '';
      if (queryArg.includes('pullRequests(')) {
        assert.ok(
          !queryArg.includes('mergeable') &&
            !queryArg.includes('mergeStateStatus') &&
            !queryArg.includes('statusCheckRollup'),
          'bulk list query must not request computed mergeability or check rollups'
        );
        return {
          status: 0,
          stdout: JSON.stringify({
            data: {
              repository: {
                pullRequests: {
                  totalCount: nodes.length,
                  nodes,
                  pageInfo: { hasNextPage: false, endCursor: null },
                },
              },
            },
          }),
          stderr: '',
        };
      }
      if (queryArg.includes('pullRequest(number:')) {
        probeQueries.push(queryArg);
        assert.ok(
          !queryArg.includes('mergeStateStatus') &&
            !queryArg.includes('statusCheckRollup'),
          'mergeability probe must only request mergeable'
        );
        if (opts.failProbe) {
          return {
            status: 1,
            stdout: '',
            stderr: 'HTTP 504 Gateway Timeout',
          };
        }
        const matches = [
          ...queryArg.matchAll(/pr_(\d+): pullRequest\(number: (\d+)\)/g),
        ];
        assert.ok(
          matches.length > 0 && matches.length <= MERGEABLE_PROBE_BATCH_SIZE,
          `probe batch size ${matches.length} must be within 1..${MERGEABLE_PROBE_BATCH_SIZE}`
        );
        /** @type {Record<string, { mergeable: string }>} */
        const repository = {};
        for (const match of matches) {
          const num = Number(match[2]);
          repository[`pr_${num}`] = {
            mergeable: prState[num]?.mergeable ?? 'UNKNOWN',
          };
        }
        return {
          status: 0,
          stdout: JSON.stringify({ data: { repository } }),
          stderr: '',
        };
      }
    }
    if (args[0] === 'pr' && args[1] === 'view') {
      const num = Number(args[2]);
      const state = prState[num] ?? { mergeable: 'UNKNOWN' };
      return {
        status: 0,
        stdout: JSON.stringify({
          statusCheckRollup: state.statusCheckRollup ?? GREEN_ROLLUP,
          mergeable: state.mergeable,
          mergeStateStatus: state.mergeStateStatus ?? 'BLOCKED',
        }),
        stderr: '',
      };
    }
    throw new Error(`Unexpected command: ${cmd} ${args.join(' ')}`);
  };

  /** @type {string[]} */
  const out = [];
  const write = process.stdout.write;
  process.stdout.write = chunk => (out.push(String(chunk)), true);
  let exitCode;
  try {
    exitCode = main(['--json'], { run, nowMs: NOW, sleep: () => {} });
  } finally {
    process.stdout.write = write;
  }
  const report = JSON.parse(out.join(''));
  const viewed = calls
    .filter(c => c[1] === 'pr' && c[2] === 'view')
    .map(c => Number(c[3]));
  return { exitCode, report, calls, probeQueries, viewed };
}

describe('Summer PR no-stall rollup budget starvation resistance (JOV-14237)', () => {
  it('6 older conflicting idle lane-fix-red PRs do not starve a newer mergeable green admission-deadlock', () => {
    const nodes = [
      ...Array.from({ length: 6 }, (_, i) =>
        listNode(i + 1, `2026-11-10T0${i}:00:00Z`, ['lane-fix-red'])
      ),
      listNode(99, '2026-11-19T00:00:00Z', ['lane-fix-red']),
    ];
    /** @type {Record<number, { mergeable: string, mergeStateStatus?: string, statusCheckRollup?: any[] }>} */
    const state = Object.fromEntries([
      ...Array.from({ length: 6 }, (_, i) => [
        i + 1,
        { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' },
      ]),
      [
        99,
        {
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'BLOCKED',
          statusCheckRollup: GREEN_ROLLUP,
        },
      ],
    ]);

    const { exitCode, report, calls, probeQueries, viewed } =
      runProductionShapedSweep(nodes, state);
    assert.equal(exitCode, 0);
    assert.equal(probeQueries.length, 1);
    assert.deepEqual(viewed, [99]);
    assert.equal(report.rollupSkipped, 0);
    assert.ok(calls.length <= MAX_GITHUB_READS);

    const pr99 = report.rows.find(
      (/** @type {{ number: number }} */ r) => r.number === 99
    );
    assert.equal(pr99.class, 'admission-deadlock');
    assert.equal(pr99.mergeable, 'MERGEABLE');
    assert.equal(pr99.checksGreen, true);
    assert.deepEqual(
      report.actionable.map((/** @type {{ number: number }} */ r) => r.number),
      [99]
    );
  });

  it('6 older conflicting prod-blocking PRs do not starve a newer mergeable prod-blocking-restack', () => {
    const nodes = [
      ...Array.from({ length: 6 }, (_, i) =>
        listNode(i + 1, `2026-11-10T0${i}:00:00Z`, [
          'prod-blocking',
          'lane-fix-red',
        ])
      ),
      listNode(100, '2026-11-20T19:50:00Z', ['prod-blocking', 'lane-fix-red']),
    ];
    /** @type {Record<number, { mergeable: string, mergeStateStatus?: string, statusCheckRollup?: any[] }>} */
    const state = Object.fromEntries([
      ...Array.from({ length: 6 }, (_, i) => [
        i + 1,
        { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' },
      ]),
      [
        100,
        {
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'BLOCKED',
          statusCheckRollup: GREEN_ROLLUP,
        },
      ],
    ]);

    const { exitCode, report, viewed } = runProductionShapedSweep(nodes, state);
    assert.equal(exitCode, 0);
    assert.deepEqual(viewed, [100]);
    assert.equal(report.rollupSkipped, 0);
    const pr100 = report.rows.find(
      (/** @type {{ number: number }} */ r) => r.number === 100
    );
    assert.equal(pr100.class, 'prod-blocking-restack');
    assert.deepEqual(
      report.actionable.map((/** @type {{ number: number }} */ r) => r.number),
      [100]
    );
  });

  it('prioritizes confirmed MERGEABLE candidates ahead of older UNKNOWN candidates', () => {
    const nodes = [
      ...Array.from({ length: 6 }, (_, i) =>
        listNode(i + 1, `2026-11-10T0${i}:00:00Z`, ['lane-fix-red'])
      ),
      listNode(99, '2026-11-19T00:00:00Z', ['lane-fix-red']),
    ];
    /** @type {Record<number, { mergeable: string, mergeStateStatus?: string, statusCheckRollup?: any[] }>} */
    const state = Object.fromEntries([
      ...Array.from({ length: 6 }, (_, i) => [
        i + 1,
        { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' },
      ]),
      [
        99,
        {
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'BLOCKED',
          statusCheckRollup: GREEN_ROLLUP,
        },
      ],
    ]);

    const { exitCode, report, viewed } = runProductionShapedSweep(nodes, state);
    assert.equal(exitCode, 0);
    assert.equal(viewed[0], 99);
    const pr99 = report.rows.find(
      (/** @type {{ number: number }} */ r) => r.number === 99
    );
    assert.equal(pr99.class, 'admission-deadlock');
    assert.deepEqual(
      report.actionable.map((/** @type {{ number: number }} */ r) => r.number),
      [99]
    );
  });

  it('chunks probes across more than 15 conflicting candidates while staying within MAX_GITHUB_READS', () => {
    const nodes = [
      ...Array.from({ length: 16 }, (_, i) =>
        listNode(i + 1, `2026-11-10T${String(i).padStart(2, '0')}:00:00Z`, [
          'lane-fix-red',
        ])
      ),
      listNode(99, '2026-11-19T00:00:00Z', ['lane-fix-red']),
    ];
    /** @type {Record<number, { mergeable: string, mergeStateStatus?: string, statusCheckRollup?: any[] }>} */
    const state = Object.fromEntries([
      ...Array.from({ length: 16 }, (_, i) => [
        i + 1,
        { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' },
      ]),
      [
        99,
        {
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'BLOCKED',
          statusCheckRollup: GREEN_ROLLUP,
        },
      ],
    ]);

    const { exitCode, report, calls, probeQueries, viewed } =
      runProductionShapedSweep(nodes, state);
    assert.equal(exitCode, 0);
    assert.equal(probeQueries.length, 2);
    assert.deepEqual(viewed, [99]);
    assert.equal(report.rollupSkipped, 0);
    assert.ok(calls.length <= MAX_GITHUB_READS);
    assert.deepEqual(
      report.actionable.map((/** @type {{ number: number }} */ r) => r.number),
      [99]
    );
  });

  it('falls back safely to bounded per-PR views if the mergeability probe fails', () => {
    const nodes = [
      ...Array.from({ length: 7 }, (_, i) =>
        listNode(i + 1, `2026-11-10T0${i}:00:00Z`, ['lane-fix-red'])
      ),
    ];
    /** @type {Record<number, { mergeable: string, mergeStateStatus?: string, statusCheckRollup?: any[] }>} */
    const state = Object.fromEntries(
      Array.from({ length: 7 }, (_, i) => [
        i + 1,
        {
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'BLOCKED',
          statusCheckRollup: GREEN_ROLLUP,
        },
      ])
    );

    const { exitCode, report, calls, viewed } = runProductionShapedSweep(
      nodes,
      state,
      { failProbe: true }
    );
    assert.equal(exitCode, 0);
    assert.equal(report.inventory.status, 'complete');
    assert.ok(calls.length <= MAX_GITHUB_READS);
    assert.ok(viewed.length > 0 && viewed.length < 7);
    assert.equal(report.byClass['admission-deadlock'], viewed.length);
  });
});
