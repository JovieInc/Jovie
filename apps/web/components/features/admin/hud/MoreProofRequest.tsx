'use client';

import { useState } from 'react';
import { DrawerButton } from '@/components/molecules/drawer';

/** Asks a claiming artist for more proof. The claim keeps waiting. */
export function MoreProofRequest({
  profileId,
  disabled,
  onAsked,
}: Readonly<{
  profileId: string;
  disabled: boolean;
  onAsked: () => void;
}>) {
  const [state, setState] = useState<'idle' | 'asking' | 'failed'>('idle');

  async function ask() {
    setState('asking');
    try {
      const response = await fetch(
        `/api/admin/claim-verifications/${encodeURIComponent(profileId)}/more-proof`,
        { method: 'POST' }
      );
      // 409: this proof is no longer waiting, so the inbox is out of date.
      if (!response.ok && response.status !== 409) {
        throw new Error('Not recorded.');
      }
      setState('idle');
      onAsked();
    } catch {
      setState('failed');
    }
  }

  return (
    <div className='flex flex-wrap items-center gap-3'>
      <DrawerButton
        type='button'
        tone='secondary'
        disabled={disabled || state === 'asking'}
        onClick={() => void ask()}
      >
        Ask For More Proof
      </DrawerButton>
      {state === 'failed' ? (
        <p role='alert' className='text-xs text-secondary-token'>
          Not recorded. Try again.
        </p>
      ) : null}
    </div>
  );
}
