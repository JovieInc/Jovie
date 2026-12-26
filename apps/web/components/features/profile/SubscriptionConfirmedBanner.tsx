'use client';

import { useEffect, useState } from 'react';
import { Banner, type BannerProps } from '@/components/feedback/Banner';
import { useFanConfirmation } from '@/lib/notifications/fan-confirmation-client';
import { cn } from '@/lib/utils';

const neutral = 'border-default bg-surface-1 [&>svg]:text-secondary-token';

export function fanNotice({
  view,
  confirm,
  resend,
  dismiss,
}: Pick<
  ReturnType<typeof useFanConfirmation>,
  'view' | 'confirm' | 'resend'
> & { dismiss?: () => void }): BannerProps {
  const again = resend && { label: 'Resend', onClick: resend };
  switch (view) {
    case 'confirm':
    case 'saving':
      return { title: 'Confirming your email…', className: neutral };
    case 'retry':
      return {
        title: 'Couldn’t confirm your email',
        variant: 'error',
        action: { label: 'Confirm', onClick: confirm },
      };
    case 'invalid':
      return {
        title: 'This link is no longer valid',
        description: 'Sign up again for a new link.',
        className: neutral,
        action: {
          label: 'Get New Link',
          href: '?mode=subscribe',
          onClick: dismiss,
        },
      };
    case 'failed':
      return {
        title: 'We couldn’t send the email',
        className: neutral,
        description: again ? undefined : 'Try again in a moment.',
        action: again,
      };
    case 'sending':
      return { title: 'Sending another link…', className: neutral };
    case 'pending':
      return {
        title: 'Check your email to confirm',
        className: neutral,
        action: again,
      };
    default:
      return {
        variant: 'success',
        title: 'Notifications on!',
        description: "You'll receive updates from this artist.",
      };
  }
}

export function SubscriptionConfirmedBanner({
  artistId = '',
  onVisible,
}: {
  readonly artistId?: string;
  readonly onVisible?: (visible: boolean) => void;
} = {}) {
  const confirmation = useFanConfirmation(artistId);
  const [legacy, setLegacy] = useState(false);
  const visible = Boolean(confirmation.view || legacy);

  useEffect(() => {
    setLegacy(
      !artistId &&
        new URLSearchParams(globalThis.location.search).get('subscribed') ===
          'confirmed'
    );
  }, [artistId]);
  useEffect(() => onVisible?.(visible), [visible, onVisible]);

  if (!visible) return null;
  const notice = fanNotice(confirmation);

  return (
    <div
      className={
        onVisible
          ? undefined
          : 'pointer-events-none absolute inset-x-0 top-0 z-30 mx-auto w-full max-w-lg px-4'
      }
      style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 0.5rem)' }}
      data-testid='subscription-confirmed-banner-viewport'
    >
      <div className='rounded-lg bg-surface-1'>
        <Banner
          {...notice}
          onDismiss={() => {
            setLegacy(false);
            confirmation.dismiss();
          }}
          className={cn('pointer-events-auto', notice.className)}
          testId='subscription-confirmed-banner'
        />
      </div>
    </div>
  );
}
