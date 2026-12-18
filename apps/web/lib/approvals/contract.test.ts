import { describe, expect, it } from 'vitest';
import {
  APPROVAL_CONTRACT,
  APPROVAL_NOTIFICATION,
  APPROVAL_RISKS,
  type ApprovalItem,
  approvalActionFromVerb,
  approvalActionOf,
  approvalDecisionForAction,
  approvalDecisionKey,
  approvalDedupeKey,
  approvalNotificationCategory,
  approvalPushPayload,
  approvalResolvedPayload,
  isDecisionDefaultAllowed,
  isTraceparent,
  isValidApprovalContent,
  requiresDeviceAuthentication,
} from './contract';

const item: ApprovalItem = {
  contract: APPROVAL_CONTRACT,
  id: 'apv_item_1',
  recipientUserId: 'user_1',
  workspace: 'ov',
  source: 'summer',
  sourceRef: 'card_1',
  revision: 'rev_1',
  dedupeKey: approvalDedupeKey('summer', 'card_1', 'rev_1'),
  title: 'Ship the new pricing card?',
  recommendation: 'Yes: it matches the Pen frame.',
  facts: ['Checks green'],
  risk: 'low',
  screenshotUrl: 'https://example.test/shot.png',
  deepLink: '/app/ov/inbox/apv_item_1',
  decisionDefault: null,
  itemType: 'ov.summer.card',
  actor: null,
  origin: null,
  requestedSchema: null,
  evidence: [],
  spend: null,
  expiresAt: null,
  traceparent: null,
  state: 'open',
  createdAt: '2026-12-05T21:00:00Z',
  decidedAt: null,
  decision: null,
  decidedVia: null,
};

describe('approval contract', () => {
  it('dedupes the same source, ref and revision to one key', () => {
    const a = approvalDedupeKey('summer', 'card_1', 'rev_1');
    expect(approvalDedupeKey('summer', 'card_1', 'rev_1')).toBe(a);
    expect(a).toMatch(/^apv_[0-9a-f]{16}$/);
  });

  it('gives a new revision, ref or source a new key', () => {
    const a = approvalDedupeKey('summer', 'card_1', 'rev_1');
    expect(approvalDedupeKey('summer', 'card_1', 'rev_2')).not.toBe(a);
    expect(approvalDedupeKey('summer', 'card_2', 'rev_1')).not.toBe(a);
    expect(approvalDedupeKey('linear', 'card_1', 'rev_1')).not.toBe(a);
  });

  it('does not let field boundaries collide', () => {
    expect(approvalDedupeKey('summer', 'a', 'bc')).not.toBe(
      approvalDedupeKey('summer', 'ab', 'c')
    );
  });

  it('guards approving every risk but low, and never guards rejecting', () => {
    for (const risk of APPROVAL_RISKS) {
      expect(requiresDeviceAuthentication(risk, 'approve')).toBe(
        risk !== 'low'
      );
      expect(requiresDeviceAuthentication(risk, 'reject')).toBe(false);
      expect(approvalNotificationCategory(risk)).toBe(
        risk === 'low'
          ? APPROVAL_NOTIFICATION.category
          : APPROVAL_NOTIFICATION.guardedCategory
      );
    }
  });

  it('builds an actionable push that collapses on the item', () => {
    const payload = approvalPushPayload({ ...item, risk: 'spend' });
    expect(payload.aps.category).toBe(APPROVAL_NOTIFICATION.guardedCategory);
    expect(payload.aps['mutable-content']).toBe(1);
    expect(payload.aps['thread-id']).toBe('summer');
    expect(payload.approvalId).toBe(item.id);
    expect(payload.imageUrl).toBe(item.screenshotUrl);
  });

  it('builds a silent resolved push and a stable decision key', () => {
    expect(approvalResolvedPayload('x')).toEqual({
      aps: { 'content-available': 1 },
      type: 'approval.resolved',
      approvalId: 'x',
    });
    expect(approvalDecisionKey('x', 'approve')).toBe('x:approve');
  });
});

describe('approval contract: MCP elicitation mapping (JOV-17585)', () => {
  it('maps legacy labels onto ElicitResult actions and back', () => {
    expect(approvalActionFromVerb('approve')).toBe('accept');
    expect(approvalActionFromVerb('reject')).toBe('decline');
    expect(approvalActionFromVerb('cancel')).toBe('cancel');
    expect(approvalDecisionForAction('accept')).toBe('approve');
    expect(approvalDecisionForAction('decline')).toBe('reject');
    expect(approvalDecisionForAction('cancel')).toBeNull();
  });

  it('reports the asker answer for each closed state', () => {
    expect(approvalActionOf({ state: 'open', decision: null })).toBeNull();
    expect(
      approvalActionOf({ state: 'superseded', decision: null })
    ).toBeNull();
    expect(approvalActionOf({ state: 'expired', decision: null })).toBe(
      'cancel'
    );
    expect(approvalActionOf({ state: 'decided', decision: 'approve' })).toBe(
      'accept'
    );
    expect(approvalActionOf({ state: 'decided', decision: 'reject' })).toBe(
      'decline'
    );
  });

  it('never allows a silent yes on a guarded risk', () => {
    const deadline = '2026-12-19T00:00:00Z';
    for (const risk of APPROVAL_RISKS) {
      expect(
        isDecisionDefaultAllowed(risk, {
          decision: 'approve',
          summary: 'Ship',
          deadline,
        })
      ).toBe(risk === 'low');
      expect(
        isDecisionDefaultAllowed(risk, {
          decision: 'reject',
          summary: 'Skip',
          deadline,
        })
      ).toBe(true);
      expect(isDecisionDefaultAllowed(risk, null)).toBe(true);
    }
  });

  it('validates W3C traceparent values', () => {
    expect(
      isTraceparent('00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01')
    ).toBe(true);
    expect(
      isTraceparent('00-00000000000000000000000000000000-b7ad6b7169203331-01')
    ).toBe(false);
    expect(isTraceparent('not-a-trace')).toBe(false);
  });

  it('checks accept content against the restricted requested schema', () => {
    const schema = {
      type: 'object',
      properties: {
        caption: { type: 'string', maxLength: 10 },
        price: { type: 'integer', minimum: 1, maximum: 100 },
        public: { type: 'boolean' },
        tier: { type: 'string', enum: ['a', 'b'] },
      },
      required: ['caption'],
    } as const;
    expect(isValidApprovalContent(null, null)).toBe(true);
    expect(isValidApprovalContent(null, { caption: 'x' })).toBe(false);
    expect(
      isValidApprovalContent(schema, {
        caption: 'Hi',
        price: 5,
        public: true,
        tier: 'a',
      })
    ).toBe(true);
    expect(isValidApprovalContent(schema, { price: 5 })).toBe(false);
    expect(isValidApprovalContent(schema, { caption: 'x'.repeat(11) })).toBe(
      false
    );
    expect(isValidApprovalContent(schema, { caption: 'x', price: 1.5 })).toBe(
      false
    );
    expect(isValidApprovalContent(schema, { caption: 'x', tier: 'c' })).toBe(
      false
    );
    expect(isValidApprovalContent(schema, { caption: 'x', extra: 1 })).toBe(
      false
    );
  });
});
