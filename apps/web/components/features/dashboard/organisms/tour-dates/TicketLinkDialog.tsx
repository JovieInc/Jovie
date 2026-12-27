'use client';

import { ConfirmDialog, Input } from '@jovie/ui';
import { useState } from 'react';
import { normalizeTicketUrl } from '@/lib/events/ticket-url';
import { useUpdateTourDateMutation } from '@/lib/queries/useTourDateMutations';
import type { TourDateViewModel } from '@/lib/tour-dates/types';

export function TicketLinkDialog({
  id,
  profileId,
  onClose,
  onSaved,
}: Readonly<{
  id: string;
  profileId: string;
  onClose: () => void;
  onSaved: (date: TourDateViewModel) => void;
}>) {
  const [value, setValue] = useState('');
  const update = useUpdateTourDateMutation(profileId);
  const ticketUrl = normalizeTicketUrl(value);
  return (
    <ConfirmDialog
      open
      onOpenChange={open => {
        if (!open) onClose();
      }}
      title='Add Ticket Link'
      confirmLabel='Save'
      confirmDisabled={!ticketUrl}
      onConfirm={async () => {
        if (ticketUrl) onSaved(await update.mutateAsync({ id, ticketUrl }));
      }}
    >
      <Input
        type='url'
        aria-label='Ticket Link'
        value={value}
        onChange={event => setValue(event.target.value)}
        placeholder='https://'
      />
    </ConfirmDialog>
  );
}
