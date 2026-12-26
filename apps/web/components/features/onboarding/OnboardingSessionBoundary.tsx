'use client';

import { Button } from '@jovie/ui';
import type { UIMessage } from 'ai';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { APP_ROUTES } from '@/constants/routes';
import { useJovieAuth } from '@/hooks/useJovieAuth';
import {
  type AuthOfferHandoff,
  persistAuthOfferHandoff,
} from '@/lib/auth/auth-shell-offer';
import { OnboardingShell, type OnboardingShellProps } from './OnboardingShell';
import { OnboardingStepFrame } from './OnboardingStepFrame';
import { restoreOnboardingStep } from './onboardingChatHelpers';
import {
  CONTEXT_CHANGED,
  onboardingRequest,
} from './onboardingChatTransport.request';

export interface OnboardingSessionSnapshot {
  readonly identityId: string | null;
  readonly conversationId: string | null;
  readonly owned: boolean;
  readonly messages: UIMessage[];
}
type Snapshot = OnboardingSessionSnapshot;

export interface OnboardingSessionBoundaryProps
  extends Omit<OnboardingShellProps, 'hasSavedWaitlistRequest'> {
  readonly offerHandoff?: AuthOfferHandoff | null;
  /** Account whose durable pending request the server resolved for this page. */
  readonly savedWaitlistRequestIdentityId?: string | null;
  /**
   * Server-resolved snapshot for a visitor with no account and no onboarding
   * cookie, whose restored conversation is known to be empty. Skips the
   * hydrate -> auth -> fetch waterfall so the real chat paints with the HTML
   * instead of "Restoring your conversation". Ignored if the client resolves
   * to a different identity.
   */
  readonly initialSnapshot?: OnboardingSessionSnapshot;
}

/** Cold restore / account switch — keep the nightly stall window tight. */
const RESTORE_TIMEOUT_MS = 10_000;
const LINK_RESTORE_FAIL_COPY =
  'We could not link this conversation to your account. Try again.';

function restoreDestination(body: unknown, identity: string): string | null {
  if (
    !body ||
    typeof body !== 'object' ||
    !('errorCode' in body) ||
    body.errorCode !== 'ONBOARDING_ACCESS_CHANGED' ||
    !('identityId' in body) ||
    body.identityId !== identity ||
    !('redirectTo' in body)
  )
    return null;
  const destination = body.redirectTo;
  return destination === APP_ROUTES.DASHBOARD ||
    destination === APP_ROUTES.UNAVAILABLE ||
    destination === APP_ROUTES.USER_CREATION_ERROR
    ? destination
    : null;
}

/** Resolve history before mounting useChat, and discard it on identity changes. */
export function OnboardingSessionBoundary({
  initialSnapshot,
  offerHandoff,
  savedWaitlistRequestIdentityId,
  ...props
}: OnboardingSessionBoundaryProps) {
  const router = useRouter();
  useEffect(() => {
    if (offerHandoff) persistAuthOfferHandoff(offerHandoff);
  }, [offerHandoff]);
  const { isLoaded, isSignedIn, userId, signOut } = useJovieAuth();
  const [authExpired, setAuthExpired] = useState(false);
  const identity = isLoaded
    ? (userId ?? 'anonymous')
    : initialSnapshot || authExpired
      ? 'anonymous'
      : null;
  const [revision, setRevision] = useState(0);
  // Retrying a read must not reset or remount the conversation being linked.
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    identity: string;
    revision: number;
    snapshot: Snapshot;
    allowHandoff: boolean;
    linkedAccount: string | null;
  } | null>(
    initialSnapshot
      ? {
          identity: 'anonymous',
          revision: 0,
          snapshot: initialSnapshot,
          allowHandoff: true,
          linkedAccount: null,
        }
      : null
  );
  const [failure, setFailure] = useState<{
    identity: string;
    revision: number;
    attempt: number;
    /** Diagnostic code for the nightly stall annotation (JOV-7653). */
    code: string;
  } | null>(null);
  // Read by the restore effect only to skip a server-seeded first load, so
  // retries and resets can re-read without depending on a new snapshot.
  const loadedRef = useRef(loaded);
  useLayoutEffect(() => {
    loadedRef.current = loaded;
  }, [loaded]);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const actionIdentity = useRef(identity);
  useLayoutEffect(() => {
    actionIdentity.current = identity;
  }, [identity]);
  const initialIdentity = useRef<string | null>(null);

  const draft = useRef<{ owner: string | null; value: string } | null>(null);
  useEffect(() => {
    const invalidate = (event: Event) => {
      const value = (event as CustomEvent<unknown>).detail;
      draft.current = {
        owner: identity,
        value: typeof value === 'string' ? value : '',
      };
      setLoaded(null);
      setFailure(null);
      setRevision(current => current + 1);
    };
    window.addEventListener(CONTEXT_CHANGED, invalidate);
    return () => window.removeEventListener(CONTEXT_CHANGED, invalidate);
  }, [identity]);

  const restoring =
    !identity || loaded?.identity !== identity || loaded.revision !== revision;
  const linking =
    identity !== null &&
    identity !== 'anonymous' &&
    loaded?.identity === 'anonymous' &&
    loaded.revision === revision &&
    (loaded.linkedAccount === null || loaded.linkedAccount === identity);
  const failed =
    failure?.identity === identity &&
    failure.revision === revision &&
    failure.attempt === restoreAttempt;
  const cold = restoring && !linking && !failed;
  // One clock for the whole visible wait, including auth initialization.
  // The identity can arrive partway through without buying another ten seconds.
  useLayoutEffect(() => {
    if (!cold) return;
    const paint =
      revision === 0 && restoreAttempt === 0 && !initialSnapshot && !loaded
        ? performance.getEntriesByName?.('first-contentful-paint')[0]?.startTime
        : undefined;
    const elapsed = paint === undefined ? 0 : performance.now() - paint;
    const timer = setTimeout(
      () => {
        const owner = actionIdentity.current ?? 'anonymous';
        setAuthExpired(true);
        setFailure(null);
        setLoaded({
          identity: owner,
          revision,
          allowHandoff: false,
          linkedAccount: null,
          snapshot: {
            identityId: owner === 'anonymous' ? null : owner,
            conversationId: null,
            owned: false,
            messages: restoreOnboardingStep(
              [],
              draft.current?.owner === owner ? draft.current.value : ''
            ),
          },
        });
        draft.current = null;
      },
      Math.max(0, RESTORE_TIMEOUT_MS - elapsed)
    );
    return () => clearTimeout(timer);
  }, [cold, revision, restoreAttempt, initialSnapshot, loaded]);

  useEffect(() => {
    if (!identity || !restoring) return;
    initialIdentity.current ??= identity;
    const seeded = loadedRef.current;
    if (linking && seeded?.linkedAccount === null) {
      // Bind the in-tab handoff once. A different account must never inherit
      // the frozen conversation while the first account's request is pending.
      setLoaded(current =>
        current && current === seeded
          ? { ...current, linkedAccount: identity }
          : current
      );
    }
    const controller = new AbortController();
    let cancelled = false;
    void (async () => {
      // Distinct failure codes feed data-restore-error so the nightly
      // auth.setup stall annotation (JOV-7653) can distinguish an HTTP
      // failure (status:<n>), an identity/snapshot mismatch, a body parse
      // failure, and a network/abort path without server log access.
      const fail = (code: string) => {
        if (!cancelled)
          setFailure({ identity, revision, attempt: restoreAttempt, code });
      };
      try {
        const response = await onboardingRequest(
          '/api/onboarding/conversation',
          {
            cache: 'no-store',
            signal: controller.signal,
          }
        );
        if (response.status === 403) {
          const body: unknown = await response.json().catch(() => null);
          const destination = restoreDestination(body, identity);
          if (destination) {
            if (!cancelled) router.replace(destination);
            return;
          }
        }
        if (!response.ok) throw new Error(`restore-status:${response.status}`);
        const snapshot: Snapshot = await response.json();
        if (
          draft.current &&
          (snapshot.identityId ?? 'anonymous') !== identity
        ) {
          // Auth changed in a different tab. Reinitialize the provider and
          // server props together. Never mount another owner's history.
          if (!cancelled) window.location.replace(APP_ROUTES.START);
          return;
        }
        if (
          (snapshot.identityId ?? 'anonymous') !== identity ||
          !Array.isArray(snapshot.messages) ||
          typeof snapshot.owned !== 'boolean' ||
          (snapshot.conversationId !== null &&
            typeof snapshot.conversationId !== 'string')
        )
          throw new Error('restore-invalid-restore');
        if (!cancelled) {
          const value =
            draft.current?.owner === identity ? draft.current.value : '';
          draft.current = null;
          setFailure(null);
          setLoaded({
            identity,
            revision,
            snapshot: {
              ...snapshot,
              messages: restoreOnboardingStep(snapshot.messages, value),
            },
            linkedAccount: null,
            allowHandoff:
              revision === 0 &&
              restoreAttempt === 0 &&
              snapshot.messages.length === 0 &&
              initialIdentity.current === identity,
          });
        }
      } catch (error) {
        if (cancelled) return;
        const code =
          error instanceof DOMException &&
          (error.name === 'AbortError' || error.name === 'TimeoutError')
            ? 'restore-abort'
            : error instanceof TypeError
              ? 'restore-network'
              : error instanceof Error &&
                  /^restore-(status:.+|invalid-restore)$/.test(error.message)
                ? error.message.slice('restore-'.length)
                : 'restore-body';
        fail(code);
      }
    })();
    return () => {
      cancelled = true;

      controller.abort();
    };
  }, [identity, revision, restoreAttempt, router, restoring, linking]);

  const retryRestore = () => {
    setFailure(null);
    setRestoreAttempt(current => current + 1);
  };

  const runAction = async (action: 'restart' | 'logout') => {
    if (actionPending || chatBusy || !identity) return;
    const owner = identity;
    const postAction = (conversationId: string | null) =>
      onboardingRequest('/api/onboarding/conversation', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action,
          identityId: userId,
          conversationId,
        }),
      });
    setActionPending(true);
    setActionError(null);
    try {
      const response = await postAction(
        loaded?.snapshot.conversationId ?? null
      );
      // JOV-10170: the boundary's snapshot conversation id is frozen at page
      // load. A conversation the chat created after that (a fresh visitor's
      // first message mints one server-side) made the restart 409 instead of
      // resetting, so Start Over only worked after a manual reload plus a
      // second click. Refresh the snapshot once and retry with the live id.
      let actionResponse = response;
      if (action === 'restart' && response.status === 409) {
        const refreshed = await onboardingRequest(
          '/api/onboarding/conversation',
          {
            cache: 'no-store',
          }
        );
        if (refreshed.ok) {
          const fresh: Snapshot = await refreshed.json();
          if ((fresh.identityId ?? 'anonymous') !== identity)
            throw new Error('action failed');
          actionResponse = await postAction(fresh.conversationId ?? null);
        }
      }
      if (!actionResponse.ok) throw new Error('action failed');
      if (actionIdentity.current !== owner) return;
      if (action === 'logout') await signOut({ redirectUrl: APP_ROUTES.START });
      else {
        // Remove URL handoffs too: reload must not resubmit the old starter.
        globalThis.history.replaceState(null, '', APP_ROUTES.START);
        setRevision(current => current + 1);
      }
    } catch {
      if (actionIdentity.current === owner)
        setActionError(
          action === 'logout'
            ? 'We could not log you out. Try again.'
            : 'We could not start a new conversation. Try again.'
        );
    } finally {
      setActionPending(false);
    }
  };

  if (restoring) {
    const failureCode = failed ? failure.code : null;
    // Freeze this tab's anonymous handoff during linking. Never keep the
    // previous account on screen during an account-to-account switch.
    if (linking && loaded) {
      const linkFailed =
        failed &&
        (failureCode === 'restore-abort' ||
          failureCode === 'restore-network' ||
          /^status:5\d\d$/.test(failureCode ?? ''));
      // Permission and invalid-snapshot failures hide the frozen conversation.
      // Network, timeout, and temporary server failures keep it available to retry.
      if (!failed || linkFailed) {
        return (
          <>
            <OnboardingShell
              {...props}
              key={`anonymous:${revision}:${loaded.snapshot.conversationId ?? 'new'}`}
              isSignedIn={false}
              intentId={loaded.allowHandoff ? props.intentId : undefined}
              starterHandoff={loaded.allowHandoff ? props.starterHandoff : null}
              entryProfile={loaded.allowHandoff ? props.entryProfile : null}
              initialMessages={loaded.snapshot.messages}
              conversationId={loaded.snapshot.conversationId}
              resumeOwnedConversation={loaded.snapshot.owned}
              onBusyChange={setChatBusy}
              controlsDisabled
              // Ownership is unresolved even after a retryable failure.
              // Freeze chat interaction; the independent Retry stays usable.
              actionPending
              actionError={linkFailed ? LINK_RESTORE_FAIL_COPY : null}
            />
            {linkFailed ? (
              <div className='pointer-events-none fixed inset-x-0 bottom-6 z-banner flex justify-center px-4'>
                <Button
                  className='pointer-events-auto'
                  data-testid='onboarding-link-restore-retry'
                  onClick={retryRestore}
                >
                  Try Again
                </Button>
              </div>
            ) : null}
          </>
        );
      }
    }
    // The restore state sits on the same canvas as the steps, so nothing
    // repaints when the saved setup resolves.
    return (
      <OnboardingStepFrame>
        <div
          className='flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-10 text-center'
          role={failed ? 'alert' : 'status'}
          aria-live='polite'
          data-testid='onboarding-session-boundary'
          data-restore-state={failed ? 'failed' : 'restoring'}
          data-restore-error={failureCode ?? undefined}
          data-auth-state={
            isLoaded ? (userId ? 'signed-in' : 'anonymous') : 'loading'
          }
        >
          <div className='flex w-full max-w-80 flex-col items-center'>
            <h1 className='text-balance text-lg font-medium leading-snug text-primary-token'>
              {failed
                ? 'Your conversation could not be restored.'
                : 'Restoring your conversation…'}
            </h1>
            <p className='mt-2 min-h-10 text-app leading-relaxed text-secondary-token'>
              {failed
                ? failureCode === 'restore-network'
                  ? 'Check your connection, then try again. Retrying will not reset your conversation.'
                  : 'Try again to pick up where you left off. Retrying will not reset your conversation.'
                : 'Picking up where you left off.'}
            </p>
            <div className='mt-6 flex min-h-9 items-center justify-center gap-3'>
              {failed ? (
                <>
                  <Button onClick={retryRestore}>Try Again</Button>
                  <Button asChild variant='secondary'>
                    <a
                      href={
                        isSignedIn ? APP_ROUTES.DASHBOARD : APP_ROUTES.SIGNIN
                      }
                    >
                      {isSignedIn ? 'Open Jovie' : 'Sign In'}
                    </a>
                  </Button>
                </>
              ) : null}
            </div>
            <div className='mt-4 min-h-9'>
              {failed ? (
                <>
                  {isSignedIn ? (
                    <Button
                      variant='ghost'
                      disabled={actionPending}
                      onClick={() => {
                        void runAction('logout');
                      }}
                    >
                      Log Out
                    </Button>
                  ) : null}
                  {actionError ? <p role='alert'>{actionError}</p> : null}
                </>
              ) : null}
            </div>
          </div>
        </div>
      </OnboardingStepFrame>
    );
  }
  const allowHandoff = loaded.allowHandoff;
  return (
    <OnboardingShell
      {...props}
      key={`${identity}:${revision}:${loaded.snapshot.conversationId ?? 'new'}`}
      isSignedIn={isSignedIn}
      hasSavedWaitlistRequest={
        Boolean(savedWaitlistRequestIdentityId) &&
        savedWaitlistRequestIdentityId === identity
      }
      intentId={allowHandoff ? props.intentId : undefined}
      starterHandoff={allowHandoff ? props.starterHandoff : null}
      entryProfile={allowHandoff ? props.entryProfile : null}
      initialMessages={loaded.snapshot.messages}
      conversationId={loaded.snapshot.conversationId}
      resumeOwnedConversation={loaded.snapshot.owned}
      onRestart={() => {
        void runAction('restart');
      }}
      onLogout={() => {
        void runAction('logout');
      }}
      onBusyChange={setChatBusy}
      controlsDisabled={chatBusy}
      actionPending={actionPending}
      actionError={actionError}
    />
  );
}
