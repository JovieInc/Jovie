'use client';

import { Button } from '@jovie/ui';
import { useCallback, useEffect, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { AuthShell } from '@/features/auth';
import type { SavePageAuth } from '@/features/auth/save-page-auth';
import { useJovieAuth } from '@/hooks/useJovieAuth';
import {
  type ClaimHandoffStatus,
  useOnboardingClaimRetry,
} from '@/hooks/useOnboardingClaimHandoff';
import { trackSetupOnce } from '@/lib/analytics/signup-funnel-client';
import { SEND_UNCONFIRMED_COPY } from '@/lib/auth/email-code-errors';
import type { UpgradePreview } from '@/lib/billing/upgrade-preview';
import { OnboardingPagePreview } from './OnboardingLiveStep';
import { OnboardingStepHeading } from './OnboardingStepFrame';

export interface SavePageProps {
  readonly conversationId?: string | null;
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

type Page = SavePageAuth['page'];
function restore(key: string): Page {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (value?.step === 'session' && Date.now() - value.sent < 600000)
      return { step: 'session', sent: value.sent };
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
    return 'Today’s signup limit has been reached';
  if (reason === 'hold_open_learnings')
    return 'Signups are paused while we fix an issue';
  return 'Signups are paused for a health check';
}

const claimDetails: Record<ClaimHandoffStatus, string> = {
  idle: 'Getting your page ready…',
  pending: 'Saving your page…',
  'retry-after-webhook': 'Checking your account…',
  claimed: 'Opening the next step…',
  'no-op': 'Your page hasn’t been saved yet',
  error: 'We couldn’t save your page',
  'intake-required': 'We couldn’t confirm your artist details',
  'waitlist-saved': 'Your address is saved',
  'identity-conflict': 'This profile belongs to another account',
};

function ClaimActions({
  status,
  conversationId,
}: Readonly<{ status: ClaimHandoffStatus; conversationId?: string | null }>) {
  const retry = useOnboardingClaimRetry();
  const { userId, signOut } = useJovieAuth();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (['idle', 'pending', 'retry-after-webhook', 'claimed'].includes(status))
    return null;
  // Use the same identity and conversation checks as the account menu.
  async function changeSession(action: 'logout' | 'restart') {
    if (busy || !userId) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch('/api/onboarding/conversation', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, identityId: userId, conversationId }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Session changed');
      if (action === 'logout') await signOut({ redirectUrl: APP_ROUTES.START });
      else globalThis.location.replace(APP_ROUTES.START);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  const conflict = status === 'identity-conflict';
  return (
    <div className='flex flex-col items-center gap-4'>
      <Button
        type='button'
        size='lg'
        className='min-w-32'
        disabled={busy}
        onClick={conflict ? () => void changeSession('logout') : retry}
      >
        {conflict ? 'Switch Account' : 'Try Again'}
      </Button>
      <Button
        type='button'
        variant='ghost'
        size='lg'
        disabled={busy}
        onClick={() => void changeSession('restart')}
      >
        Start Over
      </Button>
      {failed && <p role='alert'>Please try again.</p>}
    </div>
  );
}

export function OnboardingSaveStep({
  preview,
  conversationId,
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
  readonly handoff?: ClaimHandoffStatus;
  readonly accessKind: 'waitlist' | 'claim';
}) {
  const { username } = preview.artist;
  const key = 'save-page:' + flowId + ':' + username;
  const [page, setPage] = useState<Page>(() => restore(key));
  const [providerFailed, setProviderFailed] = useState(false);
  const [wrong, setWrong] = useState(false);
  const go = useCallback(
    (next: Page) => {
      setProviderFailed(false);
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
  useEffect(() => {
    if (!handoff && page.step === 'save')
      trackSetupOnce({ step: 'save_shown' });
  }, [handoff, page.step]);
  const title = {
    save: 'Save your page',
    email: 'What’s your email?',
    code: 'Check your email',
    session: 'Finish signing in',
  }[activePage.step];
  const detail =
    activePage.step === 'code' ? (
      wrong ? (
        <span role='alert'>That code didn’t match. Use the newest email</span>
      ) : activePage.unconfirmed ? (
        <span role='alert'>{SEND_UNCONFIRMED_COPY}</span>
      ) : (
        'We sent a code to ' + activePage.email
      )
    ) : activePage.step === 'email' ? (
      'We’ll send you a code'
    ) : activePage.step === 'session' ? (
      'jov.ie/' + username
    ) : providerFailed ? (
      <span role='alert'>That didn’t work. Try again or use email</span>
    ) : holdReason ? (
      <span role='status'>{holdMessage(holdReason)}</span>
    ) : (
      'jov.ie/' + username
    );
  return (
    <section
      className='flex min-h-0 flex-1 flex-col items-center overflow-y-auto overflow-x-clip'
      data-onboarding-step={activePage.step}
      data-claim-status={handoff}
      data-onboarding-save=''
      aria-label={title}
    >
      <div className='w-full shrink-0 break-words px-4'>
        <OnboardingStepHeading
          title={title}
          detail={
            handoff ? (
              <span role='status' data-testid='onboarding-claim-handoff-copy'>
                {claimDetails[handoff]}
              </span>
            ) : (
              detail
            )
          }
        />
      </div>
      <div
        className='system-b-onboarding-live-actions w-full max-w-xs px-2'
        data-onboarding-auth-anchor
      >
        {handoff ? (
          <ClaimActions status={handoff} conversationId={conversationId} />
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
              sent: (email, unconfirmed) =>
                go({ step: 'code', email, sent: Date.now(), unconfirmed }),
              providerFailed: setProviderFailed,
              wrong: setWrong,
              start: () => firstVisit(flowId, 'auth_start'),
              complete: () => go({ step: 'session', sent: Date.now() }),
            }}
          />
        ) : (
          <p role='status'>Sign-in is unavailable. Try again later.</p>
        )}
      </div>
      {activePage.step === 'save' || activePage.step === 'session' ? (
        <OnboardingPagePreview preview={preview} />
      ) : null}
    </section>
  );
}
