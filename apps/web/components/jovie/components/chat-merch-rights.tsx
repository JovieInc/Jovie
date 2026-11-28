import { Button } from '@jovie/ui';
import { Loader2 } from 'lucide-react';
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

export function MerchRightsConfirmButton({
  pending,
  disabled,
  onClick,
}: {
  readonly pending: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Button
      type='button'
      size='sm'
      className='w-fit'
      onClick={onClick}
      disabled={disabled}
    >
      {pending ? (
        <Loader2 className='h-3.5 w-3.5 animate-spin' aria-hidden />
      ) : null}
      I own these rights
    </Button>
  );
}
