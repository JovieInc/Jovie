import { Button } from '@jovie/ui';
import { Loader2 } from 'lucide-react';

/** The artist's own confirm of the merch rights check for this release. */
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
