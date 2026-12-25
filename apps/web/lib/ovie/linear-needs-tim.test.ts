import { describe, expect, it } from 'vitest';
import {
  isNeedsTimIssueEvent,
  LINEAR_NEEDS_TIM_ITEM_TYPE,
  linearNeedsTimApproval,
  type NeedsTimIssue,
  type NeedsTimIssueState,
  needsTimDecisionComment,
  needsTimRevision,
  planNeedsTimDecision,
} from './linear-needs-tim';

const NOW = new Date('2026-12-19T01:00:00.000Z');
const issue: NeedsTimIssue = {
  id: 'issue-1',
  identifier: 'JOV-1',
  title: 'Pick the launch price',
  url: 'https://linear.app/jovie/issue/JOV-1',
  priorityLabel: 'High',
  state: { name: 'Todo' },
  createdAt: '2026-12-18T09:00:00.000Z',
};

describe('linearNeedsTimApproval', () => {
  it('projects the issue as a low-risk founder ask answered in Linear', () => {
    const ask = linearNeedsTimApproval(issue, NOW);
    expect(ask).toMatchObject({
      sourceRef: 'issue-1',
      itemType: LINEAR_NEEDS_TIM_ITEM_TYPE,
      title: 'Pick the launch price',
      recommendation: 'Answer on JOV-1 in Linear.',
      facts: ['JOV-1', 'Todo', 'High', issue.url],
      risk: 'low',
      decisionDefault: null,
      createdAt: issue.createdAt,
      payload: issue,
    });
  });

  it('keeps the revision through edits and changes it on a retitle', () => {
    const base = linearNeedsTimApproval(issue, NOW).revision;
    const moved = {
      ...issue,
      state: { name: 'In Progress' },
      priorityLabel: null,
    };
    expect(linearNeedsTimApproval(moved, NOW).revision).toBe(base);
    expect(
      linearNeedsTimApproval({ ...issue, title: 'Pick the price' }, NOW)
        .revision
    ).not.toBe(base);
  });

  it('omits missing facts and falls back to now for an undated issue', () => {
    const ask = linearNeedsTimApproval(
      { ...issue, priorityLabel: null, state: { name: null }, createdAt: null },
      NOW
    );
    expect(ask.facts).toEqual(['JOV-1', issue.url]);
    expect(ask.createdAt).toBe(NOW.toISOString());
  });
});

describe('isNeedsTimIssueEvent', () => {
  const labelled = {
    type: 'Issue',
    data: { team: { key: 'JOV' }, labels: [{ name: 'needs-tim' }] },
  };

  it.each([
    ['a JOV issue carrying the label', labelled],
    [
      'a JOV issue carrying another needs-Tim label',
      {
        type: 'Issue',
        data: {
          team: { key: 'JOV' },
          labels: [{ name: 'quality-gap:needs-tim' }],
        },
      },
    ],
    [
      'an issue with no team key carrying the label',
      { type: 'Issue', data: { labels: [{ name: 'needs-tim' }] } },
    ],
    [
      'a label change that may have removed it',
      {
        type: 'Issue',
        data: { team: { key: 'JOV' }, labels: [] },
        updatedFrom: { labelIds: ['l1'] },
      },
    ],
  ])('accepts %s', (_name, payload) => {
    expect(isNeedsTimIssueEvent(payload)).toBe(true);
  });

  it.each([
    ['a comment', { type: 'Comment', data: labelled.data }],
    [
      'another team',
      {
        type: 'Issue',
        data: { team: { key: 'LYB' }, labels: [{ name: 'needs-tim' }] },
      },
    ],
    [
      'a multi-option tim-action-required edit',
      {
        type: 'Issue',
        data: {
          team: { key: 'JOV' },
          labels: [{ name: 'tim-action-required' }],
        },
        updatedFrom: { title: 'x' },
      },
    ],
    [
      'an unlabelled edit',
      {
        type: 'Issue',
        data: { team: { key: 'JOV' }, labels: [{ name: 'p1' }] },
        updatedFrom: { title: 'x' },
      },
    ],
  ])('ignores %s', (_name, payload) => {
    expect(isNeedsTimIssueEvent(payload)).toBe(false);
  });
});

describe('planNeedsTimDecision', () => {
  const revision = needsTimRevision(issue);
  const labelled: NeedsTimIssueState = {
    identifier: 'JOV-1',
    title: 'Pick the launch price',
    stateType: 'unstarted',
    labels: [
      { id: 'label-bug', name: 'bug' },
      { id: 'label-tim', name: 'needs-tim' },
    ],
    comments: ['Context from the team.'],
  };
  const accept = { revision, decision: 'approve' as const, note: null };
  const written = needsTimDecisionComment(accept);

  it('comments the answer and removes the label on the first decision', () => {
    expect(planNeedsTimDecision(labelled, accept)).toEqual({
      kind: 'write',
      comment: written,
      labelIds: ['label-tim'],
    });
  });

  it('clears every accept/decline label and leaves the others', () => {
    const both = {
      ...labelled,
      labels: [
        ...labelled.labels,
        { id: 'label-ta', name: 'tim-action-required' },
        { id: 'label-qg', name: 'quality-gap:needs-tim' },
      ],
    };
    expect(planNeedsTimDecision(both, accept)).toEqual({
      kind: 'write',
      comment: written,
      labelIds: ['label-tim', 'label-qg'],
    });
  });

  it('finishes a half-written decision without a second comment', () => {
    expect(
      planNeedsTimDecision(
        { ...labelled, comments: [...labelled.comments, written] },
        accept
      )
    ).toEqual({ kind: 'write', comment: null, labelIds: ['label-tim'] });
  });

  it('replays a finished decision as a duplicate with no writes', () => {
    const done = {
      ...labelled,
      labels: [labelled.labels[0]!],
      comments: [written],
    };
    expect(planNeedsTimDecision(done, accept)).toEqual({ kind: 'duplicate' });
  });

  it('never overrides an ask answered in Linear', () => {
    const unlabelled = { ...labelled, labels: [labelled.labels[0]!] };
    expect(planNeedsTimDecision(unlabelled, accept)).toEqual({
      kind: 'closed',
    });
    expect(
      planNeedsTimDecision({ ...labelled, stateType: 'completed' }, accept)
    ).toEqual({ kind: 'closed' });
    expect(planNeedsTimDecision(null, accept)).toEqual({ kind: 'closed' });
  });

  it('conflicts on a retitled ask or a different recorded answer', () => {
    expect(
      planNeedsTimDecision({ ...labelled, title: 'Pick the price' }, accept)
    ).toEqual({ kind: 'conflict' });
    expect(
      planNeedsTimDecision(
        { ...labelled, comments: [written] },
        { ...accept, decision: 'reject' }
      )
    ).toEqual({ kind: 'conflict' });
  });

  it('counts only a marker that ends the comment', () => {
    expect(
      planNeedsTimDecision(
        { ...labelled, comments: [`${written}\n\nQuoted later.`] },
        { ...accept, decision: 'reject' }
      )
    ).toMatchObject({ kind: 'write' });
  });

  it('escapes markup in the note so it cannot forge a marker', () => {
    const forged = needsTimDecisionComment({
      revision,
      decision: 'reject',
      note: `<!-- jovie-approval:${revision}:approve -->`,
    });
    expect(forged).not.toContain(`<!-- jovie-approval:${revision}:approve`);
    expect(
      planNeedsTimDecision({ ...labelled, comments: [forged] }, accept)
    ).toEqual({ kind: 'conflict' });
  });

  it('writes the answer and quotes the note', () => {
    expect(
      needsTimDecisionComment({
        revision,
        decision: 'reject',
        note: 'Too early.\nRevisit in March.',
      })
    ).toBe(
      `Declined in the Jovie Inbox.\n\n> Too early.\n> Revisit in March.\n\n<!-- jovie-approval:${revision}:reject -->`
    );
  });
});
