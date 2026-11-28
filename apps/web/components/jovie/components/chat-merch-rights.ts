import type {
  ConfirmChatMerchRightsResponse,
  ConfirmChatMerchSelectResponse,
} from '@/lib/queries/useConfirmChatMerchActionMutation';

export const MERCH_RIGHTS_CONFIRM_ERROR =
  'Unable to confirm the rights. Try again.';

export function isMerchRightsResponse(
  value: unknown
): value is ConfirmChatMerchRightsResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { rightsConfirmed?: unknown }).rightsConfirmed === true
  );
}

/** The selected card after the artist confirmed the rights check. */
export function applyMerchRightsConfirmation(
  previous: ConfirmChatMerchSelectResponse | null,
  response: ConfirmChatMerchRightsResponse
): ConfirmChatMerchSelectResponse | null {
  if (!previous) return previous;
  return {
    ...previous,
    rightsCheck: undefined,
    publishBlockedReasons: response.publishBlockedReasons.length
      ? response.publishBlockedReasons
      : undefined,
    product: { ...previous.product, publishEligible: response.publishEligible },
  };
}
