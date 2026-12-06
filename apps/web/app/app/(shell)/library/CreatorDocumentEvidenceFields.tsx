import { Button } from '@jovie/ui';
import type { EvidenceClaim } from '@/lib/creator-documents/domain';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import { capitalizeFirst } from '@/lib/utils/string-utils';

export function CreatorDocumentStage({
  document,
}: Readonly<{ document: CreatorDocumentListItem }>) {
  return (
    <div className='grid grid-cols-2 gap-x-3 gap-y-1 border-y border-subtle py-2 text-xs text-secondary-token'>
      <span>Stage</span>
      <span className='text-right'>
        {capitalizeFirst(document.stage.replaceAll('_', ' '))}
      </span>
      <span>Revision</span>
      <span className='text-right'>R{document.currentRevision}</span>
      <span>Evidence</span>
      <span className='text-right'>
        {document.stage === 'private_draft'
          ? 'Open for review'
          : 'Ledger frozen'}
      </span>
      <span>Capture</span>
      <span className='text-right'>
        {document.stage === 'capture_ready'
          ? `R${document.currentRevision} handed to capture`
          : 'Not handed off'}
      </span>
    </div>
  );
}

export function CreatorDocumentEvidenceFields({
  claimText,
  claimKind,
  evidenceState,
  sourceRecordId,
  isDirty,
  isSaving,
  canReview,
  onClaimText,
  onClaimKind,
  onEvidenceState,
  onSourceRecordId,
  onAddClaim,
  onCompleteReview,
}: Readonly<{
  claimText: string;
  claimKind: EvidenceClaim['kind'];
  evidenceState: EvidenceClaim['evidenceState'];
  sourceRecordId: string;
  isDirty: boolean;
  isSaving: boolean;
  canReview: boolean;
  onClaimText: (value: string) => void;
  onClaimKind: (value: EvidenceClaim['kind']) => void;
  onEvidenceState: (value: EvidenceClaim['evidenceState']) => void;
  onSourceRecordId: (value: string) => void;
  onAddClaim: () => void;
  onCompleteReview: () => void;
}>) {
  const canAddClaim =
    !isDirty &&
    !isSaving &&
    claimText.trim().length > 0 &&
    (evidenceState !== 'supported' || sourceRecordId.trim().length > 0);
  return (
    <fieldset
      className='flex flex-col gap-2 border-t border-subtle pt-3'
      disabled={isDirty}
    >
      <legend className='text-sm font-medium text-primary-token'>
        Evidence Claim
      </legend>
      <textarea
        aria-label='Claim Text'
        value={claimText}
        onChange={event => onClaimText(event.target.value)}
        placeholder='One factual statement from this exact script revision'
        className='min-h-20 resize-y rounded-md border border-subtle bg-surface-1 p-2 text-base'
      />
      <div className='grid grid-cols-2 gap-2'>
        <select
          aria-label='Claim Type'
          value={claimKind}
          onChange={event =>
            onClaimKind(event.target.value as EvidenceClaim['kind'])
          }
          className='rounded-md border border-subtle bg-surface-1 px-2 py-1 text-base focus-visible:outline-2 focus-visible:outline-offset-2'
        >
          <option value='fact'>Fact</option>
          <option value='inference'>Inference</option>
          <option value='opinion'>Opinion</option>
          <option value='anecdote'>Anecdote</option>
        </select>
        <select
          aria-label='Evidence State'
          value={evidenceState}
          onChange={event =>
            onEvidenceState(
              event.target.value as EvidenceClaim['evidenceState']
            )
          }
          className='rounded-md border border-subtle bg-surface-1 px-2 py-1 text-base focus-visible:outline-2 focus-visible:outline-offset-2'
        >
          <option value='supported'>Supported</option>
          {claimKind === 'fact' ? null : (
            <>
              <option value='contested'>Contested</option>
              <option value='unresolved'>Unresolved</option>
            </>
          )}
        </select>
      </div>
      <input
        aria-label='Memory Source Record ID'
        value={sourceRecordId}
        onChange={event => onSourceRecordId(event.target.value)}
        placeholder='Private memory source record ID'
        className='rounded-md border border-subtle bg-surface-1 px-2 py-1 text-base focus-visible:outline-2 focus-visible:outline-offset-2'
      />
      <div className='flex flex-wrap gap-2'>
        <Button
          size='sm'
          variant='secondary'
          onClick={onAddClaim}
          disabled={!canAddClaim}
        >
          Add Claim
        </Button>
        <Button
          size='sm'
          variant='secondary'
          onClick={onCompleteReview}
          disabled={!canReview}
        >
          Complete Evidence Review
        </Button>
      </div>
      <p
        aria-hidden={!isDirty}
        className={`min-h-4 text-xs text-secondary-token ${isDirty ? '' : 'invisible'}`}
      >
        Save this revision before reviewing its claims.
      </p>
    </fieldset>
  );
}
