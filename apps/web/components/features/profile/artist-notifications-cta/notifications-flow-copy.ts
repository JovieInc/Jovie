import { CalendarDays, Music2, Shirt } from 'lucide-react';
import type { NotificationContentType } from '@/types/notifications';

export type ProfileMobileNotificationsFlowStep =
  | 'email'
  | 'capture_success'
  | 'otp'
  | 'name'
  | 'birthday'
  | 'preferences'
  | 'done';

/**
 * Consent wording (audience permission model). Jovie is the sender and sends
 * only verified events. Sharing with the artist is a separate, optional
 * choice made after subscribing, never implied here.
 */
export const CAPTURE_CONSENT_COPY: Record<'email' | 'sms', string> = {
  email:
    'By continuing, you agree to get emails from Jovie about this artist. Unsubscribe anytime.',
  sms: 'By continuing, you agree to get recurring automated texts from Jovie about this artist at this number. Consent is not a condition of purchase. Msg frequency varies. Msg & data rates may apply. Reply HELP for help, STOP to cancel.',
};

export type PromisedContent = Extract<
  NotificationContentType,
  'newMusic' | 'tourDates' | 'merch'
>;

const PROMISE_LABEL: Record<PromisedContent, string> = {
  newMusic: 'new music',
  tourDates: 'shows',
  merch: 'merch',
};

/** Heading matches the Get updates action; body promises only what exists. */
export function describeUpdatePromise(
  artistName: string,
  available: readonly PromisedContent[]
): { readonly title: string; readonly body: string } {
  const types = available.length > 0 ? available : (['newMusic'] as const);
  if (types.length === 1 && types[0] === 'newMusic') {
    return { title: 'Get updates', body: `New music from ${artistName}.` };
  }
  const labels = types.map(type => PROMISE_LABEL[type]);
  const list =
    labels.length > 1
      ? `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`
      : labels[0];
  return { title: 'Get updates', body: `${artistName}: ${list}.` };
}

/** Joining the list, with no promise of a later email or alert. */
export function describeJoinList(artistName: string): {
  readonly title: string;
  readonly body: string;
} {
  return { title: 'Join the list', body: `Join ${artistName}’s list.` };
}

export const PREFERENCE_META: Record<
  Extract<NotificationContentType, 'newMusic' | 'tourDates' | 'merch'>,
  {
    readonly label: string;
    readonly icon: typeof Music2;
  }
> = {
  newMusic: {
    label: 'New Music',
    icon: Music2,
  },
  tourDates: {
    label: 'Events',
    icon: CalendarDays,
  },
  merch: {
    label: 'Merch',
    icon: Shirt,
  },
};

/** The heading each step shows, in the flow body or in the drawer header. */
export function describeStepHeading({
  step,
  copy,
  artistName,
  availableContent,
  channel,
  successContactEcho,
}: {
  readonly step: ProfileMobileNotificationsFlowStep;
  readonly copy: 'updates' | 'join-list';
  readonly artistName: string;
  readonly availableContent: readonly PromisedContent[];
  readonly channel: 'email' | 'sms';
  readonly successContactEcho: string | null;
}): { readonly title: string; readonly body?: string } {
  switch (step) {
    case 'email':
      return copy === 'join-list'
        ? describeJoinList(artistName)
        : describeUpdatePromise(artistName, availableContent);
    case 'capture_success':
      if (copy === 'join-list') {
        return {
          title: 'You’re on the list',
          body: successContactEcho
            ? `${successContactEcho} is on ${artistName}’s list.`
            : `You’re on ${artistName}’s list.`,
        };
      }
      return {
        title: 'You’re on the list',
        body: successContactEcho
          ? `Updates are on for ${successContactEcho}.`
          : `${artistName} updates are on.`,
      };
    case 'otp':
      return {
        title: 'Enter the code',
        body: `Confirm your ${channel === 'sms' ? 'phone' : 'email'}.`,
      };
    case 'name':
      return {
        title: 'First Name',
        body: 'Optional. Personalizes updates.',
      };
    case 'birthday':
      return { title: 'Birthday', body: 'Optional. It stays private.' };
    case 'preferences':
      return { title: 'Alerts' };
    default:
      return copy === 'join-list'
        ? {
            title: 'You’re on the list',
            body: `You’re on ${artistName}’s list.`,
          }
        : { title: 'Alerts On', body: `${artistName} alerts are on.` };
  }
}

/** The resend button's label while the cooldown runs. */
export function formatCountdown(endTime: number) {
  const remainingMs = endTime - Date.now();
  if (remainingMs <= 0) {
    return 'Resend code';
  }

  const remainingSeconds = Math.ceil(remainingMs / 1000);
  return `Resend in ${remainingSeconds}s`;
}
