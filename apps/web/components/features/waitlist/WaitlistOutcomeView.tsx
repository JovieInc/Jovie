'use client';

import { Button } from '@jovie/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { ReturningAdmissionCheck } from '@/app/waitlist/ReturningAdmissionCheck';
import {
  OnboardingStepFrame,
  OnboardingStepHeading,
} from '@/components/features/onboarding/OnboardingStepFrame';
import { APP_ROUTES } from '@/constants/routes';
import { useAuthSafe } from '@/hooks/useClerkSafe';
import type { WaitlistAccessOutcome } from '@/lib/waitlist/access-request';

export type WaitlistDisplayOutcome =
  | WaitlistAccessOutcome
  | 'pending'
  | 'rate_limited'
  | 'receipt_unavailable';

interface WaitlistOutcomeViewProps {
  readonly recheckAdmission?: boolean;
  readonly outcome: WaitlistDisplayOutcome;
  readonly onRetry?: () => void;
  readonly email?: string | null;
  /** Only a server-confirmed reservation may be described as held. */
  readonly reservedHandle?: string | null;
  /** When places open again, only for an artist held because today is full. */
  readonly placesOpenAt?: string | null;
}

type OutcomeCopy = {
  readonly title: string;
  readonly body: string;
  readonly actionLabel?: string;
};

type HeldOutcome =
  | 'pending'
  | 'already_waitlisted'
  | 'waitlisted_gate_on'
  | 'waitlisted_capacity_full';

export function isHeldOutcome(
  outcome: WaitlistDisplayOutcome
): outcome is HeldOutcome {
  return (
    outcome === 'pending' ||
    outcome === 'already_waitlisted' ||
    outcome === 'waitlisted_gate_on' ||
    outcome === 'waitlisted_capacity_full'
  );
}

const OUTCOME_COPY: Record<
  Exclude<WaitlistDisplayOutcome, HeldOutcome>,
  OutcomeCopy
> = {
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
  recheckAdmission,
  reservedHandle,
  placesOpenAt,
}: Readonly<WaitlistOutcomeViewProps>) {
  const [needsSupport, setNeedsSupport] = useState(false);
  const showSupport = useCallback(() => setNeedsSupport(true), []);
  const supportOnly =
    needsSupport || (recheckAdmission === false && !placesOpenAt);
  const knownHandle = reservedHandle?.trim() || null;

  const { signOut } = useAuthSafe();
  const opening = useSyncExternalStore(
    subscribe,
    () =>
      placesOpenAt && Date.parse(placesOpenAt) > Date.now()
        ? formatOpening(placesOpenAt)
        : null,
    () => null
  );
  if (isHeldOutcome(outcome))
    return (
      <OnboardingStepFrame>
        <section
          className='flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 pb-8 text-center'
          data-onboarding-step='held'
        >
          <OnboardingStepHeading
            title={
              knownHandle ? 'Your address is saved' : 'Your request is saved'
            }
            detail={
              knownHandle ? (
                <bdi className='break-all'>jov.ie/{knownHandle}</bdi>
              ) : null
            }
          />
          <div className='system-b-onboarding-step-stage'>
            <p
              className='max-w-xs text-balance text-sm leading-6 text-secondary-token'
              data-testid='waitlist-next-steps'
            >
              {supportOnly
                ? 'We can’t finish sign-up for this account automatically.'
                : opening
                  ? `Today’s spots are taken. More open ${opening}.`
                  : 'We’ll keep checking your access while this page is open.'}
            </p>
          </div>
          {supportOnly ? (
            <Button asChild variant='primary' size='lg'>
              <a href={APP_ROUTES.SUPPORT}>Contact Support</a>
            </Button>
          ) : (
            <>
              <ReturningAdmissionCheck
                onSupport={showSupport}
                placesOpenAt={placesOpenAt}
                checkOnMount={recheckAdmission}
              />
              <Button
                type='button'
                variant='ghost'
                size='sm'
                className='mt-3'
                onClick={() => void signOut({ redirectUrl: APP_ROUTES.HOME })}
              >
                Sign Out
              </Button>
            </>
          )}
        </section>
      </OnboardingStepFrame>
    );
  const copy = OUTCOME_COPY[outcome];
  const isRecovery = !copy.actionLabel;
  return (
    <main className='mx-auto w-full max-w-sm text-primary-token'>
      <h1 className='text-balance text-xl font-semibold leading-7 text-on-media'>
        {copy.title}
      </h1>
      <p className='mt-3 text-sm leading-6 text-on-media/62'>{copy.body}</p>

      <div className='mt-6 flex flex-wrap items-center gap-3'>
        {copy.actionLabel ? (
          <PrimaryCtaLink href={APP_ROUTES.START} label={copy.actionLabel} />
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
    </main>
  );
}
