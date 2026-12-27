'use client';

import { PlainButton, ViewportDialog } from '@jovie/ui';
import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Banner, type BannerProps } from '@/components/feedback/Banner';
import { useProfileNotifications } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { updateContentPreferences } from '@/lib/notifications/client';
import { useFanConfirmation } from '@/lib/notifications/fan-confirmation-client';
import { cn } from '@/lib/utils';
import { useConsentCardYield } from './artist-notifications-cta/consent-card-yield';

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
        action: again,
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
  const confirmation = useFanConfirmation(artistId);
  const { view, email, inSheet, dismiss, canShare, already, confirm } =
    confirmation;
  const visible = Boolean(!inSheet && view);
  const { setSubscribedChannels, setState, setSubscriptionDetails } =
    useProfileNotifications();
  useEffect(() => {
    if (view !== 'confirmed' || !email) return;
    setSubscribedChannels(prev => ({ ...prev, email: true }));
    setSubscriptionDetails(prev => ({ ...prev, email }));
    setState('success');
  }, [view, email, setSubscribedChannels, setSubscriptionDetails, setState]);

  useEffect(() => onVisible?.(visible), [visible, onVisible]);

  if (!visible) return null;
  if (view === 'confirm' || view === 'retry' || view === 'saving') {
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
        <PlainButton
          type='button'
          disabled={view === 'saving'}
          onClick={confirm}
          className={primaryAlertAction}
        >
          {view === 'saving' ? 'Turning on…' : 'Turn On Alerts'}
        </PlainButton>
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
          <ShareEmail
            artistName={artistName}
            artistId={artistId}
            email={email}
            dismiss={dismiss}
          />
        )}
      </AlertsDialog>
    );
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
            confirmation.dismiss();
          }}
          className={cn('pointer-events-auto', notice.className)}
          testId='subscription-confirmed-banner'
        />
      </div>
    </div>
  );
}

function ShareEmail({
  artistName,
  artistId,
  email,
  dismiss,
}: Readonly<{
  artistName: string;
  artistId: string;
  email: string;
  dismiss: () => void;
}>) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  async function share() {
    setSaving(true);
    try {
      const result = await updateContentPreferences({
        artistId,
        email,
        artistEmailOptIn: true,
      });
      if (!result.success || result.updated !== 1)
        throw new Error('Share was not saved');
      dismiss();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }
  return (
    <div className='mt-7'>
      <p className='text-lg font-semibold wrap-anywhere'>
        Let {artistName} have your email too?
      </p>
      <p className='mt-2 mb-5 text-base text-secondary-token'>
        If you skip this, it stays private.
      </p>
      {failed && (
        <p role='alert' className='mb-3 text-sm'>
          We couldn’t confirm sharing. Try again.
        </p>
      )}
      <div className='space-y-2.5'>
        <PlainButton
          type='button'
          className={alertAction}
          disabled={saving}
          onClick={share}
        >
          {saving ? 'Sharing…' : 'Yes, Share It'}
        </PlainButton>
        <PlainButton
          type='button'
          className={alertAction}
          disabled={saving}
          onClick={dismiss}
        >
          No, Keep It Private
        </PlainButton>
      </div>
    </div>
  );
}

const alertActionShape =
  'flex min-h-11 w-full items-center justify-center rounded-full px-4 text-base font-semibold hover:opacity-90 disabled:opacity-60';
export const alertAction = `${alertActionShape} bg-surface-3 text-primary-token`;
export const primaryAlertAction = `${alertActionShape} bg-btn-primary text-btn-primary-foreground`;

type AlertsDialogProps = Readonly<{
  title: string;
  description: string;
  onClose: () => void;
  children?: ReactNode;
  inline?: boolean;
  portalContainer?: HTMLElement | null;
}>;

// Keep the entire task inside Safari's visual viewport, including when the
// keyboard pans the page without resizing the layout viewport.
export function AlertsDialog({
  title,
  description,
  onClose,
  children,
  inline,
  portalContainer,
}: AlertsDialogProps) {
  useConsentCardYield(!inline);
  const heading = useId();
  const detail = useId();
  const panel = (
    <div
      className='w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl bg-surface-1 px-5 pt-3 pb-8 text-left text-primary-token md:rounded-3xl'
      data-testid='profile-mobile-notifications-flow'
      style={{
        paddingBottom: 'max(var(--space-8), env(safe-area-inset-bottom))',
      }}
    >
      <div className='flex items-center justify-between gap-2'>
        <h2
          id={heading}
          aria-live='polite'
          className='text-balance text-xl font-semibold leading-6 wrap-anywhere'
        >
          {title}
        </h2>
        <PlainButton
          type='button'
          aria-label='Close'
          onClick={onClose}
          className='-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-secondary-token'
        >
          <X aria-hidden size={20} />
        </PlainButton>
      </div>
      <p
        id={detail}
        className='mt-1 mb-5 text-base leading-snug text-secondary-token wrap-anywhere'
      >
        {description}
      </p>
      {children}
    </div>
  );
  if (inline) return <div className='flex justify-center'>{panel}</div>;
  if (typeof document === 'undefined' || portalContainer === null) return null;
  return createPortal(
    <ViewportDialog
      labelledBy={heading}
      describedBy={detail}
      onDismiss={onClose}
    >
      <PlainButton
        type='button'
        tabIndex={-1}
        aria-label='Dismiss'
        className='absolute inset-0 -z-10'
        onClick={onClose}
      />
      {panel}
    </ViewportDialog>,
    portalContainer ?? document.body
  );
}
