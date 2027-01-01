// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_VOICE_REPLY_PURPOSE,
  customerVoiceReplyApprovalKey,
  customerVoiceReplyApprovalKeyMatches,
  feedbackIdFromCustomerVoiceReplyKey,
  isCustomerVoiceReplyApprovalKey,
} from './approval-key';

const ID = '11111111-2222-4333-8444-555555555555';
const SHA = 'a'.repeat(64);

describe('customer voice reply approval keys', () => {
  it('binds one item and draft hash in the idempotency key', () => {
    const key = customerVoiceReplyApprovalKey(ID, SHA);
    expect(key).toBe(`${CUSTOMER_VOICE_REPLY_PURPOSE}-${ID}-${SHA}`);
    expect(isCustomerVoiceReplyApprovalKey(key)).toBe(true);
    expect(feedbackIdFromCustomerVoiceReplyKey(key)).toBe(ID);
  });

  it('rejects unrelated idempotency keys', () => {
    expect(isCustomerVoiceReplyApprovalKey('support-mail-1')).toBe(false);
    expect(feedbackIdFromCustomerVoiceReplyKey('support-mail-1')).toBeNull();
  });

  it('keeps revert revisions bound to the same item and draft hash', () => {
    const reverted = customerVoiceReplyApprovalKey(ID, SHA, 1);
    expect(reverted).toBe(`${CUSTOMER_VOICE_REPLY_PURPOSE}-${ID}-${SHA}-r1`);
    expect(isCustomerVoiceReplyApprovalKey(reverted)).toBe(true);
    expect(feedbackIdFromCustomerVoiceReplyKey(reverted)).toBe(ID);
    expect(customerVoiceReplyApprovalKeyMatches(reverted, ID, SHA)).toBe(true);
    expect(
      customerVoiceReplyApprovalKeyMatches(reverted, ID, 'b'.repeat(64))
    ).toBe(false);
  });
});
