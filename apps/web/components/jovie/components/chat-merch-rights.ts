import type { Dispatch, SetStateAction } from 'react';
import type {
  ConfirmChatMerchRightsResponse,
  ConfirmChatMerchSelectResponse,
  useConfirmChatMerchActionMutation,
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

/**
 * Send the artist's rights confirm for the selected card, then update the
 * card in place. `onDone` gets an error message, or null on success.
 */
export function confirmSelectedMerchRights(params: {
  readonly profileId: string;
  readonly selected: ConfirmChatMerchSelectResponse;
  readonly mutate: ReturnType<
    typeof useConfirmChatMerchActionMutation
  >['mutate'];
  readonly setSelected: Dispatch<
    SetStateAction<ConfirmChatMerchSelectResponse | null>
  >;
  readonly onDone: (error: string | null) => void;
}): void {
  params.mutate(
    {
      profileId: params.profileId,
      merchCardId: params.selected.merchCardId,
      action: 'confirm_rights',
    },
    {
      onSuccess: response => {
        if (!isMerchRightsResponse(response)) {
          params.onDone(MERCH_RIGHTS_CONFIRM_ERROR);
          return;
        }
        params.setSelected(previous =>
          applyMerchRightsConfirmation(previous, response)
        );
        params.onDone(null);
      },
      onError: () => params.onDone(MERCH_RIGHTS_CONFIRM_ERROR),
    }
  );
}
