'use client';

import { Button } from '@jovie/ui';
import { createContext, type ReactNode, useContext } from 'react';
import { InspectorSection } from '@/components/molecules/inspector';
import { useClipboard } from '@/hooks/useClipboard';
import type { ManualDraft } from '@/lib/approvals/release-draft-item';

type Copies = Readonly<Record<string, readonly ManualDraft[]>>;
export const Drafts = createContext<Copies>({});

export function ReleaseDraftProvider({
  drafts,
  children,
}: Readonly<{ drafts: Copies; children: ReactNode }>) {
  return <Drafts value={drafts}>{children}</Drafts>;
}

function DraftCopy({ draft }: Readonly<{ draft: ManualDraft }>) {
  const { copy, isSuccess, isError } = useClipboard();
  return (
    <div className='space-y-1'>
      <div className='flex items-center justify-between gap-2'>
        <p className='text-sm font-medium text-primary-token'>
          {draft.platform}
        </p>
        <Button
          size='sm'
          type='button'
          variant='secondary'
          aria-label={`Copy ${draft.platform} draft`}
          onClick={() => void copy(draft.body)}
        >
          {isSuccess ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <p className='whitespace-pre-wrap break-words text-sm text-primary-token'>
        {draft.body}
      </p>
      <p role='status' className='text-xs text-secondary-token'>
        {isError ? 'Select the draft text and copy it manually.' : draft.reason}
      </p>
    </div>
  );
}

export function ReleaseDraftCopies({
  releaseId,
}: Readonly<{ releaseId: string }>) {
  const drafts = useContext(Drafts)[releaseId];
  if (!drafts?.length) return null;
  return (
    <InspectorSection title='Drafts'>
      <div className='space-y-4'>
        {drafts.map(draft => (
          <DraftCopy key={draft.platform} draft={draft} />
        ))}
      </div>
    </InspectorSection>
  );
}
