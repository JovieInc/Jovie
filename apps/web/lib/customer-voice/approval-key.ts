export const CUSTOMER_VOICE_REPLY_PURPOSE = 'customer-voice-reply';

/** The approval is bound to one item, purpose, and exact draft hash. */
export function customerVoiceReplyApprovalKey(
  id: string,
  draftSha256: string
): string {
  return `${CUSTOMER_VOICE_REPLY_PURPOSE}-${id}-${draftSha256}`;
}
