export const CUSTOMER_VOICE_REPLY_PURPOSE = 'customer-voice-reply';

/** The approval is bound to one item, purpose, and exact draft hash. */
export function customerVoiceReplyApprovalKey(
  id: string,
  draftSha256: string
): string {
  return `${CUSTOMER_VOICE_REPLY_PURPOSE}-${id}-${draftSha256}`;
}

export function isCustomerVoiceReplyApprovalKey(
  idempotencyKey: string
): boolean {
  return idempotencyKey.startsWith(`${CUSTOMER_VOICE_REPLY_PURPOSE}-`);
}

/** Feedback item id embedded in a customer-voice-reply approval key. */
export function feedbackIdFromCustomerVoiceReplyKey(
  idempotencyKey: string
): string | null {
  const match =
    /^customer-voice-reply-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-/u.exec(
      idempotencyKey
    );
  return match?.[1] ?? null;
}
