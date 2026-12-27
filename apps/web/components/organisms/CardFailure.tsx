'use client';

import { StateNotice } from '@/components/molecules/StateNotice';
import { usePortalMutation } from '@/lib/queries';
import { useOPresence } from './o-presence/OPresenceProvider';

export function CardFailureBar() {
  const portal = usePortalMutation();
  return (
    <CardFailureNotice
      pending={portal.isPending}
      error={!!portal.error}
      onClick={() =>
        portal.mutate(undefined, {
          onSuccess: data => {
            globalThis.location.href = data.url;
          },
        })
      }
    />
  );
}

export function CardFailureNotice({
  pending,
  error,
  onClick,
}: {
  readonly pending?: boolean;
  readonly error?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <StateNotice
      state='card-failed'
      shape='bar'
      urgent
      title='Your card didn’t go through'
      detail={
        error
          ? 'Couldn’t open Stripe. Try again.'
          : 'Pro comes back as soon as it does'
      }
      action={{
        label: 'Update Card',
        pending,
        onClick,
      }}
    />
  );
}

export function FloatingCardFailure() {
  const { pageComposerId, floating } = useOPresence();
  return !pageComposerId && !floating.open ? (
    <div className='fixed inset-x-3 bottom-20 z-30 mx-auto max-w-2xl md:bottom-5'>
      <CardFailureBar />
    </div>
  ) : null;
}
