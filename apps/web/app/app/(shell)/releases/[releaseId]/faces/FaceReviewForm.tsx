'use client';

import { Button, Input, NativeSelect } from '@jovie/ui';
import { useActionState, useId, useState } from 'react';

export type FaceReviewResult =
  | 'saved'
  | 'invalid'
  | 'artwork-changed'
  | 'failed'
  | null;

const messages: Record<NonNullable<FaceReviewResult>, string> = {
  saved: 'Face status saved.',
  failed: 'Could not save the face status. Try again.',
  invalid: 'Enter a face number from 1 to 100 and select a status.',
  'artwork-changed':
    'The artwork changed. Refresh and review the current artwork.',
};

export function FaceReviewForm({
  artworkKey,
  save,
}: Readonly<{
  artworkKey: string;
  save: (
    previous: FaceReviewResult,
    data: FormData
  ) => Promise<FaceReviewResult>;
}>) {
  const faceNumberId = useId();
  const approvalStatusId = useId();
  const [faceNumber, setFaceNumber] = useState('');
  const [status, setStatus] = useState('unapproved');
  const [result, action, pending] = useActionState(save, null);

  return (
    <form action={action} className='space-y-3'>
      <input type='hidden' name='artworkKey' value={artworkKey} />
      <fieldset disabled={pending} className='flex flex-wrap items-end gap-3'>
        <label htmlFor={faceNumberId} className='grid gap-1 text-app'>
          Face number
          <Input
            id={faceNumberId}
            name='faceNumber'
            value={faceNumber}
            onChange={event => setFaceNumber(event.target.value)}
            type='number'
            min={1}
            max={100}
            required
          />
        </label>
        <label htmlFor={approvalStatusId} className='grid gap-1 text-app'>
          Approval status
          <NativeSelect
            id={approvalStatusId}
            name='status'
            value={status}
            onChange={event => setStatus(event.target.value)}
            required
            options={[
              { value: 'unapproved', label: 'Unapproved' },
              { value: 'approved', label: 'Approved' },
            ]}
          />
        </label>
        <Button type='submit'>
          {pending ? 'Saving…' : 'Save face status'}
        </Button>
      </fieldset>
      <p role='status' className='min-h-5 text-app text-secondary-token'>
        {result ? messages[result] : null}
      </p>
    </form>
  );
}
