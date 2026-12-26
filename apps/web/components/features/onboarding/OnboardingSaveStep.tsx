'use client';

import { useCallback, useEffect, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { AuthShell } from '@/features/auth';
import type { UpgradePreview } from '@/lib/billing/upgrade-preview';
import { OnboardingPagePreview } from './OnboardingLiveStep';
import { OnboardingStepHeading } from './OnboardingStepFrame';

export interface SavePageProps {
  readonly preview: UpgradePreview;
  readonly flowId: string;
  readonly editAddress: () => void;
  readonly onBackChange?: (back: (() => void) | null) => void;
}

export function firstVisit(id: string, step: string) {
  try {
    const key = 'onboarding:' + id + ':' + step;
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, '1');
  } catch {
    /* Storage can be blocked in private tabs. */
  }
  return true;
}

type Page =
  | { step: 'save' | 'email' }
  | { step: 'code'; email: string; sent: number };
function restore(key: string): Page {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (value?.step === 'email') return { step: 'email' };
    if (
      value?.step === 'code' &&
      typeof value.email === 'string' &&
      Date.now() - value.sent < 600000
    )
      return value;
  } catch {
    /* Keep sign-in usable without storage. */
  }
  return { step: 'save' };
}

function holdMessage(reason: string) {
  if (reason === 'hold_capacity_full')
    return 'Today’s signup limit has been reached.';
  if (reason === 'hold_open_learnings')
    return 'Signups are paused while we fix an issue.';
  return 'Signups are paused for a health check.';
}

export function OnboardingSaveStep({
  preview,
  flowId,
  editAddress,
  onBackChange,
  accessKind,
  canSignIn = true,
  handoff,
  holdReason,
}: SavePageProps & {
  readonly canSignIn?: boolean;
  readonly holdReason?: string;
  readonly handoff?: string;
  readonly accessKind: 'waitlist' | 'claim';
}) {
  const { username } = preview.artist;
  const key = 'save-page:' + flowId + ':' + username;
  const [page, setPage] = useState<Page>(() => restore(key));
  const [wrong, setWrong] = useState(false);
  const go = useCallback(
    (next: Page) => {
      setWrong(false);
      setPage(next);
      try {
        if (next.step === 'save') sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* The in-memory step still works. */
      }
    },
    [key]
  );
  const back = useCallback(() => {
    if (page.step === 'save') editAddress();
    else go({ step: page.step === 'code' ? 'email' : 'save' });
  }, [editAddress, go, page.step]);
  useEffect(() => {
    if (handoff) return;
    onBackChange?.(back);
    return () => onBackChange?.(null);
  }, [back, onBackChange, handoff]);

  const activePage = handoff ? { step: 'save' as const } : page;
  const title = {
    save: 'Save your page',
    email: 'What’s your email?',
    code: 'Check your email',
  }[activePage.step];
  const detail =
    activePage.step === 'code' ? (
      wrong ? (
        <span role='alert'>That code didn’t match. Use the newest email</span>
      ) : (
        'We sent a code to ' + activePage.email
      )
    ) : activePage.step === 'email' ? (
      'We’ll send you a code'
    ) : (
      'jov.ie/' + username
    );
  return (
    <section
      className='flex min-h-0 flex-1 flex-col items-center overflow-y-auto overflow-x-clip'
      data-onboarding-step={activePage.step}
      data-onboarding-save=''
      aria-label={title}
    >
      <div className='w-full shrink-0 break-words px-4'>
        <OnboardingStepHeading title={title} detail={detail} />
      </div>
      <div
        className='system-b-onboarding-live-actions w-full max-w-xs px-2'
        data-onboarding-auth-anchor
      >
        {holdReason && !handoff && activePage.step === 'save' && (
          <p
            role='status'
            className='mb-2 text-center text-sm text-secondary-token'
          >
            {holdMessage(holdReason)}
          </p>
        )}
        {handoff ? (
          <p
            role='status'
            data-testid='onboarding-claim-handoff-copy'
            className='text-center text-secondary-token'
          >
            {handoff}
          </p>
        ) : canSignIn ? (
          <AuthShell
            mode='sign-up'
            compact
            suppressOneTap
            accessKind={accessKind}
            claimHandle={username}
            fallbackRedirectUrl={APP_ROUTES.START}
            savePage={{
              page,
              openEmail: () => go({ step: 'email' }),
              sent: email => go({ step: 'code', email, sent: Date.now() }),
              wrong: setWrong,
              start: () => firstVisit(flowId, 'auth_start'),
              complete: () => {
                try {
                  sessionStorage.removeItem(key);
                } catch {
                  /* Storage unavailable. */
                }
              },
            }}
          />
        ) : (
          <p role='status'>Sign-in is unavailable. Try again later.</p>
        )}
      </div>
      {activePage.step === 'save' ? (
        <OnboardingPagePreview preview={preview} />
      ) : null}
    </section>
  );
}
