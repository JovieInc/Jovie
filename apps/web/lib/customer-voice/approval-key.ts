export const CUSTOMER_VOICE_REPLY_PURPOSE = 'customer-voice-reply';

/** Rejected keys are never reused; a revert mints `-rN` through this bound. */
export const CUSTOMER_VOICE_REPLY_MAX_REVISION = 99;

/** The approval is bound to one item, purpose, exact draft hash, and filing revision. */
export function customerVoiceReplyApprovalKey(
  id: string,
  draftSha256: string,
  revision = 0
): string {
  const base = `${CUSTOMER_VOICE_REPLY_PURPOSE}-${id}-${draftSha256}`;
  return revision > 0 ? `${base}-r${revision}` : base;
}

export function isCustomerVoiceReplyApprovalKey(
  idempotencyKey: string
): boolean {
  return idempotencyKey.startsWith(`${CUSTOMER_VOICE_REPLY_PURPOSE}-`);
}

/** True when the key is this item's exact-body approval, including a revert revision. */
export function customerVoiceReplyApprovalKeyMatches(
  idempotencyKey: string,
  id: string,
  draftSha256: string
): boolean {
  const base = customerVoiceReplyApprovalKey(id, draftSha256);
  if (idempotencyKey === base) return true;
  return (
    idempotencyKey.startsWith(`${base}-r`) &&
    /^-r[1-9]\d?$/u.test(idempotencyKey.slice(base.length))
  );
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
