'use client';
import { Button, CompositeField, HostDrawnInput, PlainButton } from '@jovie/ui';
import { Bell, CheckCircle2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useProfileNotifications } from '@/components/organisms/profile-shell/ProfileNotificationsContext';
import { track } from '@/lib/analytics';
import type { ProfileAlertOptInVariant } from '@/lib/flags/contracts';
import { updateContentPreferences } from '@/lib/notifications/client';
import {
  fanLinkOpened,
  rememberSignup,
  waitingAddress,
} from '@/lib/notifications/fan-confirmation-client';
import { normalizeSubscriptionEmail } from '@/lib/notifications/validation';
import { useSubscribeNotificationsMutation } from '@/lib/queries/useNotificationStatusQuery';
import type { Artist } from '@/types/db';
import { AlertsDialog } from '../AlertsDialog';
import { InlineNotificationsFlowSkeleton } from './InlineNotificationsFlowSkeleton';
import {
  buildNotificationSourceContext,
  type NotificationSource,
  type NotificationSourceContext,
  resolveNotificationSource,
  type ShareEmailProps,
} from './types';

const alertActionShape =
  'flex min-h-11 w-full items-center justify-center rounded-full px-4 text-base font-semibold hover:opacity-90 disabled:opacity-60';
const alertAction = `${alertActionShape} bg-surface-3 text-primary-token`;
const primaryAlertAction = `${alertActionShape} bg-btn-primary text-btn-primary-foreground`;

export interface ProfileInlineNotificationsCTAProps {
  readonly artist: Artist;
  /** Content types this artist has. Defaults to new music only. */
  readonly availableContent?: ReadonlyArray<'newMusic' | 'tourDates' | 'merch'>;
  readonly onManageNotifications?: () => void;
  readonly onRegisterReveal?: (reveal: () => void) => void;
  readonly variant?: 'default' | 'hero' | 'button' | 'link';
  readonly presentation?: 'overlay' | 'inline' | 'modal' | 'drawer';
  /** Flow wording; `join-list` makes no promise of a later email. */
  readonly flowCopy?: 'updates' | 'join-list';
  readonly portalContainer?: HTMLElement | null;
  readonly autoOpen?: boolean;
  readonly hideTrigger?: boolean;
  readonly onFlowClosed?: () => void;
  /**
   * Fires whenever the overlay/modal flow opens or closes so host chrome
   * (e.g. the profile surface back button) can yield to the flow's own
   * navigation. Inline presentations never report open.
   */
  readonly onFlowOpenChange?: (open: boolean) => void;
  readonly onSubscriptionActivated?: () => void;
  readonly source?: NotificationSource;
  readonly sourceContext?: NotificationSourceContext;
  readonly triggerLabel?: string;
  /** Optional trigger className override (e.g. the 36px empty-state CTA). */
  readonly triggerClassName?: string;
  readonly experimentVariant?: ProfileAlertOptInVariant;
}

export function ProfileInlineNotificationsCTA(
  props: ProfileInlineNotificationsCTAProps
) {
  const {
    artist,
    onManageNotifications,
    onRegisterReveal,
    presentation = 'overlay',
    autoOpen,
    hideTrigger,
    onFlowClosed,
    onFlowOpenChange,
    variant,
    triggerClassName,
  } = props;
  const inline = presentation === 'inline';
  const [open, setOpen] = useState(inline || Boolean(autoOpen));
  const {
    notificationsEnabled,
    hydrationStatus,
    subscribedChannels,
    openSubscription,
  } = useProfileNotifications();
  const subscribed = Boolean(
    subscribedChannels.email || subscribedChannels.sms
  );
  const router = useRouter();
  const reveal = useCallback(() => {
    if (subscribed) {
      if (onManageNotifications) onManageNotifications();
      else router.push('?mode=subscribe');
      return;
    }
    track('subscribe_step_reveal', {
      handle: artist.handle,
      source: props.source,
    });
    openSubscription('email');
    setOpen(true);
  }, [
    subscribed,
    onManageNotifications,
    openSubscription,
    artist.handle,
    props.source,
    router,
  ]);
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener(fanLinkOpened, close);
    return () => window.removeEventListener(fanLinkOpened, close);
  }, []);
  useEffect(() => onRegisterReveal?.(reveal), [onRegisterReveal, reveal]);
  useEffect(
    () => onFlowOpenChange?.(!inline && open),
    [inline, open, onFlowOpenChange]
  );
  if (!notificationsEnabled) return null;
  if (hydrationStatus === 'checking')
    return inline ? <InlineNotificationsFlowSkeleton /> : null;

  const Icon = subscribed ? CheckCircle2 : Bell;
  return (
    <>
      {!inline && !hideTrigger && (
        <Button
          type='button'
          size='marketing'
          aria-haspopup={subscribed ? undefined : 'dialog'}
          onClick={reveal}
          className={
            triggerClassName ??
            (variant === 'hero' ? undefined : 'w-full shrink-0')
          }
          data-testid='profile-inline-notifications-trigger'
        >
          <Icon className='size-4' aria-hidden />
          {subscribed
            ? 'Alerts On'
            : props.flowCopy === 'join-list'
              ? (props.triggerLabel ?? 'Join the list')
              : 'Get Alerts'}
        </Button>
      )}
      {open && (
        <Signup
          key={artist.id}
          {...props}
          onClose={() => {
            setOpen(false);
            onFlowClosed?.();
          }}
        />
      )}
    </>
  );
}

function Signup({
  artist,
  flowCopy,
  portalContainer,
  presentation,
  autoOpen,
  source,
  sourceContext,
  experimentVariant,
  onClose,
  onSubscriptionActivated,
}: ProfileInlineNotificationsCTAProps & { readonly onClose: () => void }) {
  // Closed or reloaded while the link was on its way: the same step opens.
  const [email, setEmail] = useState(() => waitingAddress(artist.id) ?? '');
  const [view, setView] = useState<'email' | 'pending' | 'failed' | 'already'>(
    () => (waitingAddress(artist.id) ? 'pending' : 'email')
  );
  const [error, setError] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const busy = useRef(false);
  const id = useId();
  const {
    setSubscribedChannels,
    setSubscriptionDetails,
    setState,
    subscribedChannels,
  } = useProfileNotifications();
  const { mutateAsync, isPending } = useSubscribeNotificationsMutation();
  const resolved = resolveNotificationSource(source, sourceContext);
  useEffect(() => {
    if (!cooldown) return;
    const timeout = setTimeout(() => setCooldown(false), 30000);
    return () => clearTimeout(timeout);
  }, [cooldown]);
  async function send(value: string) {
    if (busy.current) return;
    const address = normalizeSubscriptionEmail(value);
    if (!address) {
      setError(true);
      return;
    }
    busy.current = true;
    setError(false);
    setEmail(address);
    const context = buildNotificationSourceContext(artist, {
      currentTab: 'home',
      ...sourceContext,
      ctaLocation: resolved,
      intent: 'music_alerts',
    });
    const submit = () =>
      mutateAsync({
        artistId: artist.id,
        channel: 'email',
        email: address,
        source: resolved,
        sourceContext: context,
        openKind:
          resolved === 'release_page'
            ? 'release'
            : presentation === 'inline'
              ? 'inline'
              : autoOpen
                ? 'automatic'
                : 'sheet',
      });
    const analytics = {
      ...context,
      channel: 'email',
      source: resolved,
      alert_opt_in_variant: experimentVariant,
    };
    track('subscribe_click', analytics);
    track('notifications_subscribe_attempt', analytics);
    try {
      const result = await submit();
      if (!result.success) throw new Error('Signup failed');
      if (result.pendingConfirmation === false) {
        setView('already');
        setSubscriptionDetails(prev => ({ ...prev, email: address }));
        setSubscribedChannels(prev => ({ ...prev, email: true }));
        setState('success');
        onSubscriptionActivated?.();
      } else {
        rememberSignup(artist.id, result, submit, address);
        setView(result.emailDispatched ? 'pending' : 'failed');
        setCooldown(Boolean(result.emailDispatched));
      }
      track('notifications_subscribe_success', {
        ...analytics,
        pending_confirmation: result.pendingConfirmation,
      });
    } catch {
      setCooldown(false);
      setView('failed');
      track('notifications_subscribe_error', analytics);
    } finally {
      busy.current = false;
    }
  }
  const confirmed = view === 'already' || Boolean(subscribedChannels.email);
  const failed = view === 'failed';
  const entry = view === 'email';
  const joinList = flowCopy === 'join-list';
  const title = confirmed
    ? 'Alerts are already on'
    : entry
      ? joinList
        ? 'Join the list'
        : 'Get ' + artist.name + ' alerts'
      : failed
        ? 'We couldn’t send the email'
        : 'Check your email';
  const description = confirmed
    ? 'You can manage your Jovie Alerts anytime.'
    : entry
      ? joinList
        ? 'Join ' + artist.name + '’s list.'
        : 'A short email from Jovie each time new music is out.'
      : failed
        ? 'We couldn’t send a link to ' +
          email +
          '. Check the address or try again.'
        : 'Open the link we sent to ' + email + ' to turn on alerts.';
  return (
    <AlertsDialog
      title={title}
      description={description}
      portalContainer={portalContainer}
      inline={presentation === 'inline'}
      onClose={onClose}
    >
      {confirmed ? (
        <a className={alertAction} href={`/${artist.handle}?mode=subscribe`}>
          Manage alerts
        </a>
      ) : entry ? (
        <>
          <form
            data-testid='profile-mobile-notifications-step-email'
            noValidate
            onSubmit={event => {
              event.preventDefault();
              void send(
                String(new FormData(event.currentTarget).get('email') ?? '')
              );
            }}
          >
            <label
              className='mb-1.5 block text-sm text-secondary-token'
              htmlFor={id}
            >
              Your email
            </label>
            <div className='text-base'>
              <CompositeField shape='md' surface='field' focusRing='neutral'>
                <HostDrawnInput
                  id={id}
                  data-testid='mobile-email-input'
                  name='email'
                  type='email'
                  inputMode='email'
                  autoComplete='email'
                  autoCapitalize='none'
                  spellCheck={false}
                  required
                  maxLength={254}
                  value={email}
                  readOnly={isPending}
                  aria-invalid={error}
                  aria-describedby={error ? id + '-error' : undefined}
                  onChange={event => {
                    setEmail(event.target.value);
                    setError(false);
                  }}
                  className='w-full'
                />
              </CompositeField>
            </div>
            {error && (
              /* design: form */
              <p
                role='alert'
                id={id + '-error'}
                className='mt-2 text-sm text-error'
              >
                Enter a valid email address.
              </p>
            )}
            <PlainButton
              type='submit'
              disabled={isPending}
              className={primaryAlertAction + ' mt-4'}
            >
              {isPending
                ? 'Sending…'
                : joinList
                  ? 'Join the list'
                  : 'Get Alerts'}
            </PlainButton>
          </form>
          <p className='mt-4 text-pretty text-sm leading-snug text-secondary-token'>
            {artist.name} can see that you joined, but not your email unless you
            share it. Unsubscribe anytime.
          </p>
        </>
      ) : (
        <>
          <PlainButton
            type='button'
            className={alertAction}
            disabled={cooldown || isPending}
            onClick={() => void send(email)}
          >
            {isPending ? 'Sending…' : 'Send Again'}
          </PlainButton>
          <PlainButton
            type='button'
            disabled={isPending}
            onClick={() => {
              setView('email');
              setCooldown(false);
            }}
            className='mt-1 min-h-11 text-sm text-secondary-token'
          >
            Wrong address? Change it
          </PlainButton>
        </>
      )}
    </AlertsDialog>
  );
}

/** Asked once alerts are on. Skipping it shares nothing. */
export function ShareEmail({
  artistName,
  artistId,
  email,
  dismiss,
}: ShareEmailProps) {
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
        /* design: message */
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
