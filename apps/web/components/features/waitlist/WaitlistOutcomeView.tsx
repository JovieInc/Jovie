'use client';

import { Button } from '@jovie/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { useAuthSafe } from '@/hooks/useClerkSafe';
import type { WaitlistAccessOutcome } from '@/lib/waitlist/access-request';

export type WaitlistDisplayOutcome =
  | WaitlistAccessOutcome
  | 'pending'
  | 'rate_limited'
  | 'receipt_unavailable';

interface WaitlistOutcomeViewProps {
  readonly outcome: WaitlistDisplayOutcome;
  readonly onRetry?: () => void;
  readonly email?: string | null;
  /** Only a server-confirmed reservation may be described as held. */
  readonly reservedHandle?: string | null;
  /** When places open again, only for an artist held because today is full. */
  readonly placesOpenAt?: string | null;
}

/** Tim's locked post-claim title (2026-11-09). */
const RESERVED_HANDLE_TITLE =
  'Your handle is reserved. You’re on the waitlist.';

type OutcomeCopy = {
  readonly title: string;
  readonly body: string;
  readonly actionLabel?: string;
  readonly showNextSteps?: boolean;
};

const OUTCOME_COPY: Record<WaitlistDisplayOutcome, OutcomeCopy> = {
  accepted: {
    title: 'You Have Access',
    body: 'Your answers are saved. Finish setting up your profile to open Jovie.',
    actionLabel: 'Continue Setup',
  },
  already_accepted: {
    title: 'You Have Access',
    body: 'Your request is approved. Continue where you left off.',
    actionLabel: 'Continue Setup',
  },
  waitlisted_gate_on: {
    title: 'Request Saved',
    body: 'Your request is saved. You can review your answers anytime.',
    showNextSteps: true,
  },
  waitlisted_capacity_full: {
    title: 'Request Saved',
    body: 'There are no open spots right now. Your answers are saved.',
    showNextSteps: true,
  },
  already_waitlisted: {
    title: 'Request Saved',
    body: 'Your request and latest answers are saved. You can review them anytime.',
    showNextSteps: true,
  },
  pending: {
    title: "You're on the waitlist.",
    body: 'Your request is saved. You can review your answers anytime.',
    showNextSteps: true,
  },
  // ui-casing-allow: recovery titles use sentence case (Tim, 2026-09-28).
  save_failed: {
    title: 'Your request could not be saved',
    body: 'Your answers are still on this device. Try again to save them.',
  },
  receipt_unavailable: {
    title: 'Your request could not be verified',
    body: 'You are signed in. Return to setup to check your saved progress.',
  },
  rate_limited: {
    title: 'Give it a moment',
    body: 'There have been several attempts. Wait a moment, then try again. Your answers are still on this device.',
  },
};

const subscribe = () => () => undefined;

/** The reset is at midnight UTC, so it is often later the same day locally. */
function formatOpening(opensAt: string): string {
  const at = new Date(opensAt);
  const day =
    at.toDateString() === new Date().toDateString() ? 'today' : 'tomorrow';
  const time = at.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${day} at ${time}`;
}

/**
 * Tells an artist held by a full day when to come back, in their own time.
 * The server can't know their time zone, so it names no time.
 */
function PlacesOpenAgain({ opensAt }: { readonly opensAt: string }) {
  const opening = useSyncExternalStore(
    subscribe,
    () => formatOpening(opensAt),
    () => null
  );
  return opening
    ? `More spots open ${opening}. Come back then and we’ll check again.`
    : 'More spots open every day. Come back and we’ll check again.';
}

function NextSteps({
  email,
  reservedHandle,
  placesOpenAt,
}: {
  readonly email?: string | null;
  readonly reservedHandle: string | null;
  readonly placesOpenAt?: string | null;
}) {
  const knownEmail = email?.trim() || null;

  return (
    <dl
      className='mt-6 space-y-4 text-sm leading-6 text-on-media/62'
      data-testid='waitlist-next-steps'
    >
      {reservedHandle ? (
        <div>
          <dt className='text-xs text-on-media/62'>Reserved Address</dt>
          <dd className='mt-1 break-words font-medium text-on-media'>
            <bdi>jov.ie/{reservedHandle}</bdi>
          </dd>
        </div>
      ) : null}
      <div>
        <dt className='text-xs text-on-media/62'>When Access Opens</dt>
        <dd className='mt-1'>
          {placesOpenAt ? (
            <PlacesOpenAgain opensAt={placesOpenAt} />
          ) : knownEmail ? (
            <>
              We’ll email{' '}
              <bdi className='break-words text-on-media/86'>{knownEmail}</bdi>.
            </>
          ) : (
            'Return here to check your access.'
          )}
        </dd>
      </div>
    </dl>
  );
}

function PrimaryCtaLink({
  href,
  label,
  testId,
  variant = 'primary',
}: {
  readonly href: string;
  readonly label: string;
  readonly testId?: string;
  readonly variant?: 'primary' | 'secondary';
}) {
  return (
    <Button asChild variant={variant} size='lg'>
      <Link href={href} data-testid={testId}>
        {label}
        <ArrowRight className='h-3.5 w-3.5' aria-hidden />
      </Link>
    </Button>
  );
}

export function WaitlistOutcomeView({
  outcome,
  onRetry,
  email,
  reservedHandle,
  placesOpenAt,
}: Readonly<WaitlistOutcomeViewProps>) {
  const copy = OUTCOME_COPY[outcome];
  const knownHandle = reservedHandle?.trim() || null;
  const isWaiting = Boolean(copy.showNextSteps);
  const hasReservation = isWaiting && Boolean(knownHandle);
  const title = hasReservation ? RESERVED_HANDLE_TITLE : copy.title;
  const savedBody = hasReservation
    ? 'Your profile is saved as a draft. It isn’t live yet.'
    : copy.body;
  const body =
    isWaiting && placesOpenAt
      ? `Today’s spots are taken. ${savedBody}`
      : savedBody;
  const isRecovery = !isWaiting && !copy.actionLabel;
  const { signOut } = useAuthSafe();

  return (
    <section className='mx-auto w-full max-w-sm text-primary-token'>
      <h1 className='text-balance text-xl font-semibold leading-7 text-on-media'>
        {title}
      </h1>
      <p className='mt-3 text-sm leading-6 text-on-media/62'>{body}</p>
      {isWaiting ? (
        <NextSteps
          email={email}
          reservedHandle={knownHandle}
          placesOpenAt={placesOpenAt}
        />
      ) : null}

      <div className='mt-6 flex flex-wrap items-center gap-3'>
        {copy.actionLabel ? (
          <PrimaryCtaLink href={APP_ROUTES.START} label={copy.actionLabel} />
        ) : null}
        {isWaiting ? (
          <PrimaryCtaLink
            href={APP_ROUTES.START}
            label={hasReservation ? 'Review Your Draft' : 'Review Your Request'}
            testId='waitlist-resume-start'
            variant='primary'
          />
        ) : null}
        {isRecovery && onRetry ? (
          <Button type='button' onClick={onRetry} variant='primary' size='lg'>
            {/* ui-casing-allow: recovery action sentence case (Tim, 2026-09-28) */}
            Try again
          </Button>
        ) : null}
        {isRecovery && !onRetry ? (
          <PrimaryCtaLink
            href={APP_ROUTES.START}
            label='Review Setup'
            testId='waitlist-recover-setup'
          />
        ) : null}
        {isRecovery ? (
          <Button
            type='button'
            onClick={() => {
              void signOut({ redirectUrl: APP_ROUTES.HOME });
            }}
            variant='ghost'
            size='lg'
            className='text-on-media/62 hover:text-on-media'
          >
            {/* ui-casing-allow: recovery action sentence case (Tim, 2026-09-28) */}
            Sign out
          </Button>
        ) : null}
      </div>
    </section>
  );
}
