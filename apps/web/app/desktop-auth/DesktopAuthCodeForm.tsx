import { Button, Input } from '@jovie/ui';
import type { FormEventHandler, ReactNode, RefObject } from 'react';
import {
  isCompleteReturnCode,
  type RedeemState,
} from './desktop-auth-contract';

interface DesktopAuthCodeFormProps {
  readonly cancelButton: ReactNode;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  /** Inline puts the field beside Continue for the short phone step. */
  readonly layout?: 'stacked' | 'inline';
  readonly onBack: () => void;
  readonly onReturnCodeChange: (value: string) => void;
  readonly onSubmit: FormEventHandler<HTMLFormElement>;
  readonly redeemState: RedeemState;
  readonly returnCode: string;
  readonly statusId: string;
}

export function DesktopAuthCodeForm({
  cancelButton,
  inputRef,
  layout = 'stacked',
  onBack,
  onReturnCodeChange,
  onSubmit,
  redeemState,
  returnCode,
  statusId,
}: DesktopAuthCodeFormProps) {
  const isRedeeming = redeemState === 'redeeming';
  const isInline = layout === 'inline';
  const input = (
    <Input
      ref={inputRef}
      aria-label='Code From Your Browser'
      aria-describedby={statusId}
      autoCapitalize='characters'
      autoComplete='one-time-code'
      inputMode='text'
      maxLength={9}
      name='return-code'
      placeholder='XXXX-XXXX'
      spellCheck={false}
      value={returnCode}
      onChange={event => onReturnCodeChange(event.target.value)}
    />
  );
  const submit = (
    <Button
      type='submit'
      variant='primary'
      size='md'
      className={isInline ? 'shrink-0' : 'w-full'}
      data-auth-action='primary'
      disabled={
        !isCompleteReturnCode(returnCode) ||
        isRedeeming ||
        redeemState === 'redeemed'
      }
    >
      {isRedeeming ? 'Signing In...' : 'Continue'}
    </Button>
  );
  return (
    <form
      className={
        isInline
          ? 'mt-4 flex w-full flex-col items-center gap-3 @lg:items-start'
          : 'mt-5 flex w-full flex-col items-center justify-center gap-4'
      }
      data-desktop-auth-layout={layout}
      data-desktop-auth-state={
        redeemState === 'redeemed' ? 'code-complete' : 'code'
      }
      data-testid='desktop-auth-code-form'
      onSubmit={onSubmit}
    >
      {isInline ? (
        <div className='flex w-full items-center gap-2'>
          <div className='min-w-0 flex-1'>{input}</div>
          {submit}
        </div>
      ) : (
        <>
          {input}
          {submit}
        </>
      )}
      <div
        className={
          isInline
            ? 'flex flex-wrap items-center justify-center gap-x-4 gap-y-2 @lg:justify-start'
            : 'flex flex-wrap items-center justify-center gap-x-4 gap-y-4'
        }
      >
        <Button
          type='button'
          variant='link'
          size='sm'
          disabled={isRedeeming}
          onClick={onBack}
        >
          Back To Sign-in Options
        </Button>
        {cancelButton}
      </div>
    </form>
  );
}
