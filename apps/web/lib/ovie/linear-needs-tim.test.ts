import { describe, expect, it } from 'vitest';
import {
  isNeedsTimIssueEvent,
  LINEAR_NEEDS_TIM_ITEM_TYPE,
  linearNeedsTimApproval,
  type NeedsTimIssue,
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
