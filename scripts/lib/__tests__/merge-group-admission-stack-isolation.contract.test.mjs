import { describe, expect, it } from 'vitest';
import {
  buildLiveQueueAdmissionReceipt,
  MergeGroupAdmissionError,
  normalizeLiveQueueEntriesPage,
  validateMergeGroupAdmissionEvent,
} from '../merge-group-admission.mjs';

const BASE = '1'.repeat(40);
const SHA_30335 = 'a'.repeat(40);
const SHA_30337 = 'b'.repeat(40);
const SHA_30312 = 'c'.repeat(40);
const SHA_ORPHAN = 'd'.repeat(40);
const SRC_30335 = 'e'.repeat(40);
const SRC_30337 = 'f'.repeat(40);
const SRC_30312 = '9'.repeat(40);
const SRC_ORPHAN = '8'.repeat(40);
const ADMITTED_AT = '2027-01-01T09:00:00Z';
const PARENT_BRANCH = 'cursor/factory-pace-forecasts-e9ac';

function eventFor(pr, head) {
  return {
    action: 'checks_requested',
    repository: { full_name: 'JovieInc/Jovie' },
    merge_group: {
      base_ref: 'refs/heads/main',
      base_sha: BASE,
      head_commit: { id: head },
      head_ref: `refs/heads/gh-readonly-queue/main/pr-${pr}-deadbeef`,
      head_sha: head,
    },
  };
}

function node({ prNumber, head, source, baseRefName = 'main', position }) {
  return {
    id: `MQE_${prNumber}`,
    enqueuedAt: ADMITTED_AT,
    enqueuer: { __typename: 'User', login: 'itstimwhite' },
    baseCommit: { oid: BASE },
    headCommit: { oid: head },
    position,
    pullRequest: { baseRefName, headRefOid: source, number: prNumber },
    state: 'AWAITING_CHECKS',
  };
}

function payload(nodes) {
  return {
    data: {
      repository: {
        mergeQueue: {
          entries: {
            nodes,
            pageInfo: { endCursor: null, hasNextPage: false },
          },
        },
      },
    },
  };
}

describe('stacked sibling isolation (run 53118990214)', () => {
  const replay = () =>
    normalizeLiveQueueEntriesPage(
      payload([
        node({
          prNumber: 30335,
          head: SHA_30335,
          source: SRC_30335,
          position: 1,
        }),
        node({
          prNumber: 30337,
          head: SHA_30337,
          source: SRC_30337,
          baseRefName: PARENT_BRANCH,
          position: 2,
        }),
        node({
          prNumber: 30312,
          head: SHA_30312,
          source: SRC_30312,
          position: 3,
        }),
      ])
    ).entries;

  it('keeps a stacked non-main sibling in inventory without failing the page', () => {
    const entries = replay();
    expect(entries.map(entry => entry.prNumber)).toEqual([30335, 30337, 30312]);
    expect(entries[1].baseRefName).toBe(PARENT_BRANCH);
  });

  it('admits parent #30335 on main ahead of the stacked child', () => {
    expect(
      buildLiveQueueAdmissionReceipt({
        entries: replay(),
        evidence: validateMergeGroupAdmissionEvent(eventFor(30335, SHA_30335)),
      })
    ).toMatchObject({ admitted: true, outcome: 'admitted', pr: 30335 });
  });

  it('admits unrelated #30312 while #30337 is stacked on #30335 ahead in the same queue', () => {
    expect(
      buildLiveQueueAdmissionReceipt({
        entries: replay(),
        evidence: validateMergeGroupAdmissionEvent(eventFor(30312, SHA_30312)),
      })
    ).toMatchObject({ admitted: true, outcome: 'admitted', pr: 30312 });
  });

  it('fails only the stacked child #30337 whose live queue base is not main', () => {
    expect(() =>
      buildLiveQueueAdmissionReceipt({
        entries: replay(),
        evidence: validateMergeGroupAdmissionEvent(eventFor(30337, SHA_30337)),
      })
    ).toThrow(MergeGroupAdmissionError);
    expect(() =>
      buildLiveQueueAdmissionReceipt({
        entries: replay(),
        evidence: validateMergeGroupAdmissionEvent(eventFor(30337, SHA_30337)),
      })
    ).toThrow('live merge queue base for PR #30337 is not main');
  });

  it('fail-closes inventory when a live entry omits baseRefName', () => {
    expect(() =>
      normalizeLiveQueueEntriesPage(
        payload([
          node({
            prNumber: 123,
            head: SHA_ORPHAN,
            source: SRC_ORPHAN,
            baseRefName: '',
            position: 1,
          }),
        ])
      )
    ).toThrow('live merge queue base for PR #123 is missing');
  });

  it('still fails a genuine orphan non-main base with no parent ahead in the queue', () => {
    const entries = normalizeLiveQueueEntriesPage(
      payload([
        node({
          prNumber: 123,
          head: SHA_ORPHAN,
          source: SRC_ORPHAN,
          baseRefName: 'feat/orphan-stack',
          position: 1,
        }),
      ])
    ).entries;
    expect(() =>
      buildLiveQueueAdmissionReceipt({
        entries,
        evidence: validateMergeGroupAdmissionEvent(eventFor(123, SHA_ORPHAN)),
      })
    ).toThrow('live merge queue base for PR #123 is not main');
  });
});
