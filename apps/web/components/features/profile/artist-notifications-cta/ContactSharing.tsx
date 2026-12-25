'use client';
import { Switch } from '@jovie/ui';
import { Mail, MessageCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  useCreateSmsIntentMutation,
  useSmsIntentStatusQuery,
} from '@/lib/queries/useCreateSmsIntentMutation';
export function usePhoneSharing(artistId: string, optedIn = false) {
  const [share, setShare] = useState<boolean>();
  const [intentId, setIntentId] = useState<string>();
  const reset = useCallback(() => {
    setShare(undefined);
    setIntentId(undefined);
  }, []);
  const pending = share === true && !intentId;
  const control: PhoneSharing = {
    artistId,
    checked: share ?? optedIn,
    pending,
    onVerified: setIntentId,
    toggle: checked => {
      setIntentId(undefined);
      setShare(checked);
    },
  };
  return { share, intentId, reset, control };
}

export function ContactSharing({
  artistName,
  phoneSharing,
  showArtistEmailSection,
  artistEmailOptIn,
  onArtistEmailToggle,
}: {
  readonly artistName: string;
  readonly phoneSharing?: PhoneSharing;
  readonly showArtistEmailSection: boolean;
  readonly artistEmailOptIn: boolean;
  readonly onArtistEmailToggle?: (checked: boolean) => void;
}) {
  if (!phoneSharing && !showArtistEmailSection) return null;
  return (
    <>
      <div className='border-t border-subtle' />
      <div className='space-y-3'>
        <p className='text-app font-semibold tracking-tight text-secondary-token'>
          Optional
        </p>
        {showArtistEmailSection && (
          <ShareSwitch
            channel='email'
            artistName={artistName}
            checked={artistEmailOptIn}
            toggle={onArtistEmailToggle}
          />
        )}
        {phoneSharing && (
          <PhoneShareSwitch
            artistName={artistName}
            phoneSharing={phoneSharing}
          />
        )}
      </div>
    </>
  );
}

function ShareSwitch({
  channel,
  artistName,
  checked,
  toggle,
}: {
  readonly channel: 'email' | 'number';
  readonly artistName: string;
  readonly checked: boolean;
  readonly toggle?: (checked: boolean) => void;
}) {
  const email = channel === 'email';
  const Icon = email ? Mail : MessageCircle;
  return (
    <div className='flex items-center justify-between gap-4 py-2'>
      <div className='flex min-w-0 items-center gap-3'>
        <span className='inline-flex h-8 w-8 items-center justify-center text-secondary-token'>
          <Icon className='size-4' />
        </span>
        <div className='min-w-0 break-words'>
          <p className='text-mid font-medium tracking-tight text-primary-token'>
            {email ? 'Share My Email With' : 'Share My Number With'}{' '}
            {artistName}
          </p>
          <p className='text-pretty text-xs leading-4 text-secondary-token'>
            {email
              ? 'They can see it, email you directly, and use it in their own tools, including ads. Off unless you turn it on. You can turn it off anytime.'
              : 'They can see it, text or call you directly.'}
          </p>
        </div>
      </div>
      <Switch
        checked={checked}
        onCheckedChange={toggle}
        aria-label={`Share my ${channel} with ${artistName}`}
      />
    </div>
  );
}

export interface PhoneSharing {
  readonly checked: boolean;
  readonly artistId: string;
  readonly toggle: (value: boolean) => void;
  readonly pending: boolean;
  readonly onVerified: (intentId: string) => void;
}

function PhoneShareSwitch({
  artistName,
  phoneSharing,
}: {
  readonly artistName: string;
  readonly phoneSharing: PhoneSharing;
}) {
  const join = useCreateSmsIntentMutation();
  const intentId = join.data?.intent_id;
  const verification = useSmsIntentStatusQuery({
    intentId: intentId ?? null,
    enabled: phoneSharing.pending && Boolean(join.data?.sms_href),
  });
  const { pending, onVerified } = phoneSharing;
  const status = verification.data?.status;
  useEffect(() => {
    if (pending && intentId && status === 'confirmed') onVerified(intentId);
  }, [pending, intentId, status, onVerified]);
  const failed =
    join.isError ||
    verification.isError ||
    status === 'expired' ||
    status === 'blocked' ||
    status === 'unknown' ||
    Boolean(join.data && !join.data.sms_href);
  return (
    <NumberField
      artistName={artistName}
      checked={phoneSharing.checked}
      pending={pending}
      failed={failed}
      offline={join.isPaused || verification.fetchStatus === 'paused'}
      href={join.data?.sms_href}
      toggle={checked => {
        phoneSharing.toggle(checked);
        if (checked) join.mutate({ artistId: phoneSharing.artistId });
      }}
    />
  );
}

export function NumberField({
  artistName,
  checked,
  pending,
  failed,
  offline,
  href,
  toggle,
}: {
  readonly artistName: string;
  readonly checked: boolean;
  readonly pending: boolean;
  readonly failed?: boolean;
  readonly offline?: boolean;
  readonly href?: string | null;
  readonly toggle: (checked: boolean) => void;
}) {
  return (
    <div className='space-y-3'>
      <ShareSwitch
        channel='number'
        artistName={artistName}
        checked={checked}
        toggle={toggle}
      />
      {pending && (
        <p role='status' className='text-pretty text-sm'>
          {offline ? (
            'You’re offline. Reconnect to verify your number.'
          ) : failed ? (
            'Could not verify your number. Turn sharing off and try again.'
          ) : href ? (
            <a className='underline' href={href}>
              Send the verification text from your number to confirm it, then
              return here to save.
            </a>
          ) : (
            'Preparing verification…'
          )}
        </p>
      )}
    </div>
  );
}
