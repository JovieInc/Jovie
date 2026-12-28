'use client';

import { type ComponentType, lazy, Suspense, useEffect } from 'react';
import { Banner, type BannerProps } from '@/components/feedback/Banner';
import { SmartLinkProviderButton } from '@/features/release/SmartLinkProviderButton';
import type { useFanConfirmation } from '@/lib/notifications/fan-confirmation-client';
import { cn } from '@/lib/utils';
import { AlertsDialog } from './AlertsDialog';
import type { ShareEmailProps } from './artist-notifications-cta/types';
import { useConfirmedAlerts } from './useConfirmedAlerts';

// If the question can't load it is skipped, and a skipped question shares nothing.
const ShareEmail = lazy<ComponentType<ShareEmailProps>>(() =>
  import('./artist-notifications-cta/ProfileInlineNotificationsCTA').then(
    module => ({ default: module.ShareEmail }),
    () => ({ default: () => null })
  )
);

const neutral = 'border-default bg-surface-1 [&>svg]:text-secondary-token';

export function fanNotice({
  view,
  confirm,
  resend,
  sentTo,
  reopen,
  inPage,
  dismiss,
}: Pick<
  ReturnType<typeof useFanConfirmation>,
  'view' | 'confirm' | 'resend'
> & {
  sentTo?: string;
  reopen?: boolean;
  /** The sign-up form is on this page, under the notice. */
  inPage?: boolean;
  dismiss?: () => void;
}): BannerProps {
  const again = resend && { label: 'Send Again', onClick: resend };
  switch (view) {
    case 'confirm':
      return {
        title: 'Turn on Jovie Alerts',
        action: { label: 'Turn On Alerts', onClick: confirm },
      };
    case 'saving':
      return { title: 'Confirming your email…', className: neutral };
    case 'retry':
      return {
        title: 'Couldn’t confirm your email',
        variant: 'error',
        action: { label: 'Turn On Alerts', onClick: confirm },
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
        title: 'Check your email',
        className: neutral,
        description: sentTo && `We sent the link to ${sentTo}.`,
        action:
          again ??
          (reopen
            ? {
                label: 'Change Or Send Again',
                href: inPage ? undefined : '?mode=subscribe',
                onClick: inPage ? dismiss : undefined,
              }
            : undefined),
      };
    default:
      return {
        variant: 'success',
        title: 'Alerts are on',
        description: 'You’ll get a short email when new music is out.',
      };
  }
}

export function SubscriptionConfirmedBanner({
  artistId = '',
  artistName = 'this artist',
  onVisible,
}: {
  readonly artistId?: string;
  readonly artistName?: string;
  readonly onVisible?: (visible: boolean) => void;
} = {}) {
  const confirmation = useConfirmedAlerts(artistId);
  const { view, email, inSheet, dismiss, canShare, already, confirm } =
    confirmation;
  const visible = Boolean(!inSheet && view);

  useEffect(() => onVisible?.(visible), [visible, onVisible]);

  if (!visible) return null;
  if (view === 'confirm' || view === 'retry' || view === 'saving') {
    const turnOnLabel = view === 'saving' ? 'Turning on…' : 'Turn On Alerts';
    return (
      <AlertsDialog
        title={'Turn on ' + artistName + ' alerts'}
        description='One short email each time new music is out.'
        onClose={dismiss}
      >
        {view === 'retry' && (
          <p role='alert' className='mb-3 text-sm text-secondary-token'>
            We couldn’t turn on alerts. Try again.
          </p>
        )}
        <SmartLinkProviderButton
          primary
          label={turnOnLabel}
          ariaLabel={turnOnLabel}
          disabled={view === 'saving'}
          onClick={confirm}
        />
      </AlertsDialog>
    );
  }
  if (view === 'confirmed' && (email || already))
    return (
      <AlertsDialog
        title={already ? 'Alerts are already on' : 'Alerts are on'}
        description='You’ll get a short email when new music is out.'
        onClose={dismiss}
      >
        {canShare && email && (
          <Suspense>
            <ShareEmail
              artistName={artistName}
              artistId={artistId}
              email={email}
              dismiss={dismiss}
            />
          </Suspense>
        )}
      </AlertsDialog>
    );
  const notice = fanNotice({ ...confirmation, inPage: Boolean(onVisible) });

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
            confirmation.dismiss();
          }}
          className={cn('pointer-events-auto', notice.className)}
          testId='subscription-confirmed-banner'
        />
      </div>
    </div>
  );
}
