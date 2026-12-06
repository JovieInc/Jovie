import { describe, expect, it } from 'vitest';
import {
  APPROVAL_CONTRACT,
  APPROVAL_NOTIFICATION,
  APPROVAL_RISKS,
  type ApprovalItem,
  approvalDecisionKey,
  approvalDedupeKey,
  approvalNotificationCategory,
  approvalPushPayload,
  approvalResolvedPayload,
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
