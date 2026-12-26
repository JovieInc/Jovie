'use client';

import { Button } from '@jovie/ui';
import { useState } from 'react';
import { PRESENCE_BUTTON_DESKTOP_DENSITY } from '@/components/features/presence/PresenceStatusParts';
import { DrawerSection } from '@/components/molecules/drawer';
import { getPresenceHandle } from '@/lib/profile-surfaces/presence-handle';
import type { IdentityDecision } from './connection-suggestion-helpers';
import type { ProfileWorkspaceSurfaceRow } from './data';
import { PresenceIdentityPhoto } from './PresenceIdentityPhoto';

export function IdentityConfirmationSection({
  row,
  onDecision,
}: Readonly<{
  row: ProfileWorkspaceSurfaceRow;
  onDecision: (surfaceId: string, decision: IdentityDecision) => Promise<void>;
}>) {
  const [pendingDecision, setPendingDecision] =
    useState<IdentityDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reason = row.identityEvidence?.reason;
  if (!reason) return null;

  const decide = async (decision: IdentityDecision) => {
    setPendingDecision(decision);
    setError(null);
    try {
      await onDecision(row.id, decision);
    } catch {
      setError('Could not save your answer. Try again.');
    } finally {
      setPendingDecision(null);
    }
  };

  return (
    <DrawerSection title='Identity Check' sectionKind='details'>
      <div className='space-y-3 px-1'>
        <div className='space-y-1'>
          <p className='text-sm font-medium text-primary-token'>Is this you?</p>
          <div className='flex items-center gap-2'>
            {row.identityPhoto?.kind === 'profile' ? (
              <PresenceIdentityPhoto
                subject={row}
                artistName={row.label}
                size='sm'
              />
            ) : null}
            <p className='break-words text-sm text-primary-token'>
              {[row.label, getPresenceHandle(row)].filter(Boolean).join(' · ')}
            </p>
          </div>
          <p className='text-xs text-secondary-token'>{reason}</p>
          <p className='text-xs text-secondary-token'>
            Yes marks this page as yours.
          </p>
        </div>
        <div className='grid grid-cols-3 gap-2'>
          {(['yes', 'no', 'unsure'] as const).map(decision => (
            <Button
              key={decision}
              type='button'
              size='sm'
              variant={decision === 'yes' ? 'primary' : 'secondary'}
              loading={pendingDecision === decision}
              disabled={pendingDecision !== null}
              className={PRESENCE_BUTTON_DESKTOP_DENSITY}
              onClick={() => void decide(decision)}
            >
              {decision === 'yes' ? 'Yes' : decision === 'no' ? 'No' : 'Unsure'}
            </Button>
          ))}
        </div>
        <p
          className='min-h-4 text-xs text-error'
          role={error ? 'alert' : 'status'}
          aria-live='polite'
        >
          {error}
        </p>
      </div>
    </DrawerSection>
  );
}
