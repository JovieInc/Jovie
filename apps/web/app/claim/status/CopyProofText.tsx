'use client';

import { Button } from '@jovie/ui';
import { useClipboard } from '@/hooks/useClipboard';

const LABELS = {
  idle: 'Copy',
  success: 'Copied',
  error: 'Select Text To Copy',
} as const;

export function CopyProofText({ text }: { readonly text: string }) {
  const { copy, status } = useClipboard();
  return (
    <div className='flex items-center gap-3 rounded-xl bg-ink-on-media/50 p-3 ring-1 ring-inset ring-on-media/10'>
      <p
        className='min-w-0 flex-1 select-all wrap-anywhere text-(length:--linear-caption-size) leading-5 text-secondary-token'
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
