'use client';

import { Button } from '@jovie/ui';
import { useClipboard } from '@/hooks/useClipboard';

const LABELS = {
  idle: 'Copy Text',
  success: 'Copied',
  error: 'Select Text To Copy',
} as const;

export function CopyProofText({ text }: { readonly text: string }) {
  const { copy, status } = useClipboard();
  return (
    <div className='space-y-3'>
      <p
        className='select-all break-words rounded-md bg-surface-0 p-3 text-sm text-primary-token'
        data-testid='proof-text'
      >
        {text}
      </p>
      <Button type='button' variant='secondary' onClick={() => void copy(text)}>
        <span aria-live='polite'>{LABELS[status]}</span>
      </Button>
    </div>
  );
}
