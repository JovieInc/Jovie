'use client';

// @coverage-via apps/web/tests/unit/onboarding/OnboardingShell.sign-in-placement.test.tsx

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  Link as JovieLink,
} from '@jovie/ui';
import { Ellipsis } from 'lucide-react';
import NextLink from 'next/link';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
} from 'react';
import { AppShellFrame } from '@/components/organisms/AppShellFrame';
import { SidebarProvider } from '@/components/organisms/sidebar';
import { APP_ROUTES } from '@/constants/routes';
import { OnboardingClaimHandoffProvider } from '@/hooks/useOnboardingClaimHandoff';
import { track } from '@/lib/analytics';
import { publicEnv } from '@/lib/env-public';
import { ONBOARDING_FUNNEL_EVENTS } from '@/lib/onboarding/funnel-events';
import {
  getBrowserTurnstileHostname,
  resolveOnboardingTurnstileSiteKey,
} from '@/lib/turnstile/keys';
import { cn } from '@/lib/utils';
import { OnboardingChat } from './OnboardingChat';
import { OnboardingProfileRail } from './OnboardingProfileRailLazy';
import headerStyles from './OnboardingSessionHeader.module.css';
import { OnboardingStartStepRail } from './OnboardingStartStepRail';
import {
  isOnboardingTurnstilePanelVisible,
  OnboardingTurnstile,
  type OnboardingTurnstileState,
} from './OnboardingTurnstile';
import {
  OnboardingProfilePreviewContext,
  renderOnboardingProfilePreview,
  useOnboardingProfilePreviewControls,
} from './onboarding-profile-preview';
import { ONBOARDING_FRAME_CLASS } from './onboarding-shell-frame';
import type { OnboardingShellProps } from './onboarding-shell-types';
import { endsInTerminalNextStep } from './onboardingChatHelpers';
import { buildEntryProfileBuilderState } from './onboardingEntryProfileState';
import {
  EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  type OnboardingProfileBuilderState,
  resolvePreviewArtist,
} from './onboardingProfileRailState';
import { resolveOnboardingJourneyState } from './onboardingStartSteps';
import { useOnboardingClaim } from './useOnboardingClaim';
import { useOnboardingTurnstileFailOpen } from './useOnboardingTurnstileFailOpen';

export { ONBOARDING_FRAME_CLASS } from './onboarding-shell-frame';
export type { OnboardingShellProps } from './onboarding-shell-types';
export { buildEntryProfileBuilderState } from './onboardingEntryProfileState';

const SIGN_IN_LABEL = 'Sign in';

export function OnboardingShell({
  isSignedIn = false,
  hasSavedWaitlistRequest = false,
  intentId,
  sessionLabel,
  starterHandoff,
  turnstileTestMode = false,
  entryProfile,
  initialMessages = [],
  conversationId = null,
  resumeOwnedConversation = false,
  onRestart,
  onLogout,
  actionPending = false,
  controlsDisabled = false,
  actionError = null,
  onBusyChange,
}: OnboardingShellProps) {
  const profilePreview = useOnboardingProfilePreviewControls();
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [profileBuilderState, setProfileBuilderState] =
    useState<OnboardingProfileBuilderState>(
      EMPTY_ONBOARDING_PROFILE_BUILDER_STATE
    );
  const [turnstileState, setTurnstileState] =
    useState<OnboardingTurnstileState>({
      status: 'loading',
      message: 'Starting your chat.',
    });
  const [turnstileInstruction, setTurnstileInstruction] = useState<
    string | null
  >(null);
  const [turnstileFocusSignal, setTurnstileFocusSignal] = useState(0);
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [claimTrigger, setClaimTrigger] = useState(0);

  useEffect(() => {
    track(ONBOARDING_FUNNEL_EVENTS.ONBOARDING_STARTED, {
      surface: 'start_chat',
    });
  }, []);

  const [conversationStarted, setConversationStarted] = useState(false);
  // "Start Over" means nothing before there is a conversation to discard.
  const hasConversation =
    conversationStarted ||
    initialMessages.length > 0 ||
    conversationId !== null;

  const handleConversationActivity = useCallback(() => {
    setConversationStarted(true);
    setClaimTrigger(current => current + 1);
  }, []);

  const handleTurnstileToken = useCallback((token: string) => {
    setTurnstileToken(token);
    setTurnstileInstruction(null);
  }, []);

  const handleTurnstileStateChange = useCallback(
    (nextState: OnboardingTurnstileState) => {
      setTurnstileState(nextState);
      if (nextState.status !== 'verified' && nextState.status !== 'bypassed') {
        setTurnstileToken(null);
      }
      if (nextState.status === 'verified' || nextState.status === 'bypassed') {
        setTurnstileInstruction(null);
      }
    },
    []
  );

  const requestTurnstileVerification = useCallback(
    (message = 'One quick check before we send') => {
      setTurnstileInstruction(message);
      setTurnstileFocusSignal(current => current + 1);
    },
    []
  );

  const resetTurnstileVerification = useCallback(
    (message = 'One quick check before we send') => {
      setTurnstileToken(null);
      setTurnstileInstruction(message);
      setTurnstileResetSignal(current => current + 1);
      setTurnstileFocusSignal(current => current + 1);
    },
    []
  );

  const turnstilePanel = (
    <OnboardingTurnstile
      onToken={handleTurnstileToken}
      onStateChange={handleTurnstileStateChange}
      instruction={turnstileInstruction}
      focusSignal={turnstileFocusSignal}
      resetSignal={turnstileResetSignal}
      testMode={turnstileTestMode}
    />
  );
  const turnstileSiteKey = resolveOnboardingTurnstileSiteKey(
    getBrowserTurnstileHostname(),
    publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    turnstileTestMode
  );
  const turnstilePanelVisible = isOnboardingTurnstilePanelVisible(
    turnstileState,
    turnstileInstruction,
    turnstileSiteKey
  );

  // No dead end: a failed check sends anyway on the unverified budget.
  const failOpen = useOnboardingTurnstileFailOpen({
    state: turnstileState,
    token: turnstileToken,
    instruction: turnstileInstruction,
  });

  const handleTurnstileRequired = useCallback(
    (message?: string) => {
      requestTurnstileVerification(message);
    },
    [requestTurnstileVerification]
  );

  const { onServerRejected } = failOpen;
  const handleTurnstileRejected = useCallback(() => {
    onServerRejected();
    resetTurnstileVerification('One quick check before we send');
  }, [onServerRejected, resetTurnstileVerification]);

  // Auto-claim any anonymous transcript once Better Auth reports the user is
  // authenticated, then retry after completed chat turns. Durable waitlist
  // receipts route to /waitlist; admitted users go to checkout; missing
  // artist identity stays in this chat.
  //
  // A restored owned transcript normally waits for a genuine turn, except
  // when it already ends in a terminal next-step decision: then a claim was
  // committed whose response never arrived (the email-code form hard-navigates
  // to /start while the pre-navigation claim is in flight), and only this
  // claim's idempotent alreadyClaimed recovery can deliver the receipt
  // (golden-path cert 2026-10-31 pm, mobile walks m1-m3).
  // An existing saved request is already durable: opening it for review must
  // not replay that handoff. A new completed turn may still claim its changes.
  // The session boundary binds this server hint to the restored account.
  const awaitingClaimHandoff = useMemo(
    () => resumeOwnedConversation && endsInTerminalNextStep(initialMessages),
    [resumeOwnedConversation, initialMessages]
  );
  const claimStatus = useOnboardingClaim(
    claimTrigger,
    isSignedIn &&
      (!hasSavedWaitlistRequest || claimTrigger > 0) &&
      (!resumeOwnedConversation || awaitingClaimHandoff || claimTrigger > 0)
  );
  const isLinking =
    claimStatus === 'pending' || claimStatus === 'retry-after-webhook';
  const entryBuilderState = useMemo(
    () => buildEntryProfileBuilderState(entryProfile),
    [entryProfile]
  );
  // The chat's own state wins once it knows anything; until then the rail
  // previews the prebuilt page from `?handle=`.
  const railState = resolvePreviewArtist(profileBuilderState)
    ? profileBuilderState
    : entryBuilderState;
  const journeyState = resolveOnboardingJourneyState(
    profileBuilderState,
    entryBuilderState
  );
  // Reserve the preview's column before enrichment arrives. Updating its
  // contents must not move the conversation or the focused search field.
  const sideProfileRail = <OnboardingProfileRail state={railState} />;

  return (
    <SidebarProvider defaultOpen={false}>
      <OnboardingClaimHandoffProvider status={claimStatus}>
        <AppShellFrame
          sidebar={null}
          flushContent
          containerClassName={ONBOARDING_FRAME_CLASS}
          contentClassName='overflow-clip!'
          rightPanel={renderOnboardingProfilePreview(profilePreview, railState)}
          main={
            <div className='system-b-onboarding-frame flex min-h-0 min-w-0 flex-1'>
              <div
                className='system-b-onboarding-session relative flex min-h-0 min-w-0 flex-1 flex-col'
                data-onboarding-session={sessionLabel}
              >
                <OnboardingIdentityConflict
                  visible={claimStatus === 'identity-conflict'}
                  isSignedIn={isSignedIn}
                  onLogout={onLogout}
                  disabled={actionPending || controlsDisabled}
                  leading={<OnboardingStartStepRail state={journeyState} />}
                >
                  {(onRestart && hasConversation) || onLogout || !isSignedIn ? (
                    <OnboardingOverflowMenu
                      isSignedIn={isSignedIn}
                      onRestart={hasConversation ? onRestart : undefined}
                      onLogout={onLogout}
                      disabled={actionPending || controlsDisabled}
                    />
                  ) : null}
                </OnboardingIdentityConflict>
                <OnboardingProfilePreviewContext.Provider
                  value={profilePreview}
                >
                  <OnboardingChat
                    initialMessages={initialMessages}
                    conversationId={conversationId}
                    interactionDisabled={actionPending}
                    onBusyChange={onBusyChange}
                    intentId={intentId}
                    onConversationActivity={handleConversationActivity}
                    onProfileBuilderChange={setProfileBuilderState}
                    profilePeekState={railState}
                    starterHandoff={starterHandoff}
                    entryProfile={entryProfile}
                    turnstileToken={failOpen.token}
                    turnstileStatus={failOpen.status}
                    turnstilePanel={turnstilePanel}
                    turnstilePanelVisible={turnstilePanelVisible}
                    turnstileHasSiteKey={Boolean(turnstileSiteKey)}
                    onTurnstileRequired={handleTurnstileRequired}
                    onTurnstileRejected={handleTurnstileRejected}
                  />
                </OnboardingProfilePreviewContext.Provider>

                <OnboardingShellStatus
                  kind='error'
                  message={actionError}
                  visible={Boolean(actionError)}
                />

                <OnboardingShellStatus
                  kind='status'
                  message='Saving this conversation to your account…'
                  visible={isLinking}
                />
                <OnboardingShellStatus
                  kind='error'
                  message="We couldn't save your request. Refresh this page to try again."
                  visible={claimStatus === 'error'}
                />
              </div>
              <div className='system-b-onboarding-preview-column w-96 shrink-0'>
                {sideProfileRail}
              </div>
            </div>
          }
        />
      </OnboardingClaimHandoffProvider>
    </SidebarProvider>
  );
}

/** Presentation only: the shell's existing callbacks retain action authority. */
export function OnboardingOverflowMenu({
  isSignedIn,
  onRestart,
  onLogout,
  disabled = false,
}: Readonly<{
  isSignedIn: boolean;
  onRestart?: () => void;
  onLogout?: () => void;
  disabled?: boolean;
}>) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <IconButton ariaLabel='Onboarding options' variant='ghost' size='sm'>
          <Ellipsis aria-hidden='true' />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {onRestart ? (
          <DropdownMenuItem disabled={disabled} onSelect={onRestart}>
            Start over
          </DropdownMenuItem>
        ) : null}
        {isSignedIn && onLogout ? (
          <DropdownMenuItem disabled={disabled} onSelect={onLogout}>
            Log out
          </DropdownMenuItem>
        ) : null}
        {!isSignedIn ? (
          <DropdownMenuItem asChild>
            <NextLink href={APP_ROUTES.SIGNIN}>{SIGN_IN_LABEL}</NextLink>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Async recovery uses the existing header; details expand only on explicit request. */
export function OnboardingIdentityConflict({
  visible,
  isSignedIn,
  onLogout,
  disabled = false,
  leading,
  children,
}: Readonly<{
  visible: boolean;
  isSignedIn: boolean;
  onLogout?: () => void;
  disabled?: boolean;
  leading?: ReactNode;
  children?: ReactNode;
}>) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  useEffect(() => {
    if (!visible) setExpanded(false);
  }, [visible]);
  return (
    <div
      className='shrink-0 border-b border-subtle px-4 sm:px-6 lg:px-8'
      data-testid='onboarding-identity-recovery-slot'
    >
      <div
        className={cn(
          'mx-auto flex w-full max-w-(--system-b-chat-composer-max-width) shrink-0 items-center justify-end gap-3',
          headerStyles.header,
          leading ? 'system-b-onboarding-session-toolbar' : 'h-11'
        )}
        data-testid='onboarding-sign-in-header'
      >
        {leading ? (
          <div data-header-leading className='min-w-0 flex-1'>
            {leading}
          </div>
        ) : null}
        <div className={headerStyles.actions} data-header-actions>
          {visible ? (
            <>
              <span role='alert' aria-live='assertive' className='sr-only'>
                This artist already has a Jovie profile. Sign in with the
                original account or use the verified profile claim flow.
              </span>
              <Button
                variant='ghost'
                size='sm'
                className='mr-auto shrink-0'
                aria-expanded={expanded}
                aria-controls={detailsId}
                onClick={() => setExpanded(value => !value)}
              >
                Profile Conflict
              </Button>
            </>
          ) : null}
          {children}
        </div>
      </div>
      {visible && expanded ? (
        <div
          className='mx-auto flex w-full max-w-(--system-b-chat-composer-max-width) flex-col items-start gap-2 py-3'
          id={detailsId}
          data-testid='onboarding-identity-conflict'
        >
          <p className='text-xs leading-5 text-error'>
            This artist already has a Jovie profile. Sign in with the original
            account or use the verified profile claim flow.
          </p>
          {isSignedIn && onLogout ? (
            <Button
              variant='ghost'
              size='sm'
              disabled={disabled}
              onClick={onLogout}
            >
              Switch Account
            </Button>
          ) : !isSignedIn ? (
            <JovieLink asChild variant='compact' touchTarget>
              <NextLink href={APP_ROUTES.SIGNIN}>
                Sign In with Original Account
              </NextLink>
            </JovieLink>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function OnboardingShellStatus({
  kind,
  message,
  visible,
}: Readonly<{
  kind: 'error' | 'status';
  message: string | null;
  visible: boolean;
}>) {
  if (!visible || !message) return null;

  if (kind === 'status') {
    return (
      <div
        className='pointer-events-none absolute right-3 top-3 z-40 max-w-[min(28rem,calc(100%-1.5rem))] rounded-full border border-subtle bg-surface-0 px-3 py-1.5 shadow-card sm:right-4 sm:top-4'
        role='status'
        aria-live='polite'
        aria-busy='true'
        data-testid='onboarding-linking-status'
      >
        {/* Words, not a bare skeleton bar: a wordless placeholder after sign-up
            read as a stuck load (2026-10-31 golden-path walk). */}
        <span className='text-xs leading-5 text-secondary-token'>
          {message}
        </span>
      </div>
    );
  }

  return (
    <p
      className={cn(
        'pointer-events-none absolute right-3 top-3 z-40 max-w-[min(28rem,calc(100%-1.5rem))] rounded-full border bg-surface-0 px-3 py-1.5 text-xs leading-5 shadow-card sm:right-4 sm:top-4',
        'border-error/20 text-error'
      )}
      role='alert'
      aria-live='assertive'
    >
      {message}
    </p>
  );
}
