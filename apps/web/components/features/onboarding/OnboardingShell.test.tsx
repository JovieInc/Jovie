import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  useOnboardingClaimHandoffStatus,
  useOnboardingClaimRetry,
} from '@/hooks/useOnboardingClaimHandoff';
import { OnboardingShell } from './OnboardingShell';
import { isOnboardingStepGuardState } from './useOnboardingBrowserBack';

vi.mock('@/components/organisms/sidebar', () => ({
  SidebarProvider: ({ children }: { readonly children: ReactNode }) => (
    <>{children}</>
  ),
}));

const chatProps = vi.hoisted(() => ({
  current: null as null | {
    onConversationActivity: () => void;
    onTurnstileRequired: (message?: string) => void;
    onTurnstileRejected: () => void;
    turnstileToken: string | null;
    turnstileHasSiteKey: boolean;
    onBackChange?: (back: (() => void) | null) => void;
  },
}));

vi.mock('@/components/features/onboarding/OnboardingChat', () => ({
  OnboardingChat: (
    props: {
      readonly headerOverlay?: boolean;
      readonly turnstilePanel: ReactNode;
    } & NonNullable<typeof chatProps.current>
  ) => {
    const handoffStatus = useOnboardingClaimHandoffStatus();
    const retryClaim = useOnboardingClaimRetry();
    chatProps.current = props;
    const { headerOverlay, turnstilePanel } = props;
    return (
      <>
        <div
          data-testid='onboarding-chat'
          data-handoff-status={handoffStatus}
          data-header-overlay={headerOverlay ? 'true' : 'false'}
        />
        {turnstilePanel}
        <button type='button' onClick={retryClaim}>
          Mock Save Request
        </button>
      </>
    );
  },
}));

const turnstileProps = vi.hoisted(() => ({
  current: null as {
    readonly onToken: (token: string) => void;
    readonly instruction: string | null;
    readonly focusSignal: number;
    readonly resetSignal: number;
    readonly onStateChange?: (state: {
      status: string;
      message: string | null;
    }) => void;
  } | null,
}));

vi.mock('@/components/features/onboarding/OnboardingTurnstile', () => ({
  getBrowserTurnstileHostname: () => 'localhost',
  isOnboardingTurnstilePanelVisible: () => false,
  OnboardingTurnstile: (props: NonNullable<typeof turnstileProps.current>) => {
    turnstileProps.current = props;
    return null;
  },
  resolveTurnstileSiteKey: () => null,
}));

const claimState = vi.hoisted(() => ({
  value: 'error',
  trigger: 0,
  enabled: true,
}));
vi.mock('@/components/features/onboarding/useOnboardingClaim', () => ({
  useOnboardingClaim: (trigger: number, enabled: boolean) => {
    claimState.trigger = trigger;
    claimState.enabled = enabled;
    return claimState.value;
  },
}));

/** A restored transcript as `readOnboardingMessages` builds it. */
function nextStepTranscript(
  kind: 'waitlist' | 'instant_access' | 'needs_more_info'
) {
  return [
    ...STARTED_CONVERSATION,
    {
      id: 'm2',
      role: 'assistant' as const,
      parts: [
        { type: 'text' as const, text: 'Sign up below to hold your name.' },
        {
          type: 'dynamic-tool' as const,
          toolName: 'proposeNextStep',
          toolCallId: 'call-next-step',
          state: 'output-available' as const,
          input: {},
          output: {
            action: 'propose_next_step',
            decision: { kind, rationale: 'test', score: 1 },
          },
        },
      ],
    },
  ];
}

const STARTED_CONVERSATION = [
  {
    id: 'm1',
    role: 'user' as const,
    parts: [{ type: 'text' as const, text: 'I make music' }],
  },
];

const track = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics', () => ({ track }));

async function openOptions() {
  await vi.waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  await userEvent.click(
    screen.getByRole('button', { name: 'Onboarding options' })
  );
  return screen.findByRole('menu');
}

describe('OnboardingShell status', () => {
  it('does not offer Start over on a first visit with nothing to discard', async () => {
    render(
      <OnboardingShell
        sessionLabel='pending'
        isSignedIn={false}
        onRestart={vi.fn()}
      />
    );
    expect(screen.queryByRole('menuitem', { name: 'Sign in' })).toBeNull();
    await openOptions();
    expect(screen.queryByRole('menuitem', { name: 'Start over' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/signin?redirect_url=%2Fstart'
    );
  });

  it('keeps restart/logout in the shared menu and prevents them during a pending turn', async () => {
    const restart = vi.fn();
    const logout = vi.fn();
    const { rerender } = render(
      <OnboardingShell
        sessionLabel='pending'
        isSignedIn
        initialMessages={STARTED_CONVERSATION}
        onRestart={restart}
        onLogout={logout}
      />
    );
    // JOV-17962: the quiet canvas, not the app shell, holds the steps.
    expect(screen.getByTestId('onboarding-step-frame')).toContainElement(
      screen.getByTestId('onboarding-chat')
    );
    await openOptions();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Start over' }));
    await openOptions();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Log out' }));
    expect(restart).toHaveBeenCalledOnce();
    expect(logout).toHaveBeenCalledOnce();
    rerender(
      <OnboardingShell
        sessionLabel='pending'
        isSignedIn
        initialMessages={STARTED_CONVERSATION}
        onRestart={restart}
        onLogout={logout}
        controlsDisabled
      />
    );
    await openOptions();
    const restartItem = screen.getByRole('menuitem', { name: 'Start over' });
    const logoutItem = screen.getByRole('menuitem', { name: 'Log out' });
    expect(restartItem).toHaveAttribute('aria-disabled', 'true');
    expect(logoutItem).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(restartItem);
    fireEvent.click(logoutItem);
    expect(restart).toHaveBeenCalledOnce();
    expect(logout).toHaveBeenCalledOnce();
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });
  beforeEach(() => {
    claimState.value = 'error';
    claimState.trigger = 0;
    chatProps.current = null;
    turnstileProps.current = null;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['', false, false],
    ['configured-public-key', false, true],
    ['   ', false, false],
    ['', true, true],
  ] as const)(
    'forwards resolved key availability for configured key %j and test mode %s',
    (configuredKey, testMode, expected) => {
      vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', configuredKey);
      render(
        <OnboardingShell sessionLabel='pending' turnstileTestMode={testMode} />
      );

      expect(chatProps.current?.turnstileHasSiteKey).toBe(expected);
    }
  );

  it.each([false, true])(
    'forwards the server-selected Turnstile test mode (%s) to the widget',
    testMode => {
      render(
        <OnboardingShell sessionLabel='pending' turnstileTestMode={testMode} />
      );

      expect(turnstileProps.current).toMatchObject({ testMode });
    }
  );

  it('explains identity recovery without suggesting another handle or a blind retry', () => {
    claimState.value = 'identity-conflict';
    render(<OnboardingShell sessionLabel='pending' />);
    const alert = screen.getByText(/This artist already has a Jovie profile/);
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('Sign in with the original account');
    fireEvent.click(screen.getByRole('button', { name: 'Profile Conflict' }));
    expect(
      screen.getByRole('link', { name: 'Sign In with Original Account' })
    ).toHaveAttribute('href', '/signin?redirect_url=%2Fstart');
    expect(
      alert.closest('[data-testid=onboarding-identity-recovery-slot]')
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "We couldn't save your request. Refresh this page to try again."
      )
    ).not.toBeInTheDocument();
  });

  it('keeps recovery below navigation and above the transcript, using existing logout authority', async () => {
    claimState.value = 'identity-conflict';
    const logout = vi.fn();
    render(
      <OnboardingShell
        sessionLabel='conflict'
        isSignedIn
        onRestart={vi.fn()}
        onLogout={logout}
      />
    );
    const header = screen.getByTestId('onboarding-sign-in-header');
    const slot = screen.getByTestId('onboarding-identity-recovery-slot');
    expect(slot).toContainElement(header);
    fireEvent.click(screen.getByRole('button', { name: 'Profile Conflict' }));
    fireEvent.click(screen.getByRole('button', { name: 'Switch Account' }));
    expect(logout).toHaveBeenCalledOnce();
    await openOptions();
    expect(
      screen.getByRole('menuitem', { name: 'Log out' })
    ).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByRole('link', { name: /claim/i })).toBeNull();
  });

  it('keeps the existing header when async conflict arrives and opens details only on request', () => {
    claimState.value = 'idle';
    const { rerender } = render(<OnboardingShell sessionLabel='stable' />);
    const slot = screen.getByTestId('onboarding-identity-recovery-slot');
    claimState.value = 'identity-conflict';
    rerender(<OnboardingShell sessionLabel='stable' />);
    expect(screen.getByTestId('onboarding-identity-recovery-slot')).toBe(slot);
    expect(
      screen.queryByRole('link', { name: 'Sign In with Original Account' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Profile Conflict' }));
    expect(
      screen.getByRole('link', { name: 'Sign In with Original Account' })
    ).toBeVisible();
  });

  it('renders claim-error with error token (JOV-6773; ONB-36 handoff publishes same status)', () => {
    render(<OnboardingShell sessionLabel='pending' />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(
      "We couldn't save your request. Refresh this page to try again."
    );
    expect(alert.className).toContain('border-error/20');
    expect(alert.className).toContain('text-error');
    expect(alert.className).not.toMatch(/\bred-\d/);
  });

  it('keeps the account menu in the frame header, above the step column, with no step rail (JOV-7193, JOV-17962)', () => {
    render(<OnboardingShell sessionLabel='pending' />);

    const header = screen.getByTestId('onboarding-sign-in-header');
    const session = screen
      .getByTestId('onboarding-chat')
      .closest('[data-onboarding-session]');
    expect(session).toHaveClass('flex', 'flex-col', 'min-h-0', 'flex-1');
    expect(session).toHaveClass('system-b-onboarding-session');
    expect(session).not.toContainElement(header);
    expect(header.closest('header')).not.toBeNull();
    expect(screen.queryByTestId('onboarding-start-step-rail')).toBeNull();
  });

  it('uses the canonical compact icon button and keeps its accessible name without an icon', () => {
    render(<OnboardingShell sessionLabel='pending' />);
    const trigger = screen.getByRole('button', { name: 'Onboarding options' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger.className).toContain('before:h-11');
    expect(trigger.className).toContain('before:w-11');
    trigger.replaceChildren();
    expect(screen.getByRole('button', { name: 'Onboarding options' })).toBe(
      trigger
    );
    trigger.focus();
    expect(trigger).toHaveFocus();
  });

  it('dismisses the menu with Escape and returns focus without resetting the conversation', async () => {
    const restart = vi.fn();
    render(
      <OnboardingShell
        sessionLabel='pending'
        initialMessages={STARTED_CONVERSATION}
        onRestart={restart}
      />
    );
    const menu = await openOptions();
    fireEvent.keyDown(menu, { key: 'Escape' });
    await vi.waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await vi.waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Onboarding options' })
      ).toHaveFocus()
    );
    expect(restart).not.toHaveBeenCalled();
  });

  it('never dead-ends a failed bot check: the chat sends on the unverified path', () => {
    render(<OnboardingShell sessionLabel='pending' />);

    act(() => {
      turnstileProps.current?.onStateChange?.({
        status: 'error',
        message: null,
      });
    });

    expect(screen.queryByText(/couldn.t start your chat/i)).toBeNull();
    expect(chatProps.current?.turnstileToken).toBe('jv-unverified:error');
  });

  it('keeps scripted chat below the in-flow header without a challenge', () => {
    render(<OnboardingShell sessionLabel='new' requiresTurnstile={false} />);
    expect(turnstileProps.current).toBeNull();
    const chat = screen.getByTestId('onboarding-chat');
    expect(chat).toHaveAttribute('data-header-overlay', 'false');
  });

  it.each([
    MEGARAN_ENTRY,
    { status: 'available', handle: 'newartist' },
  ] as const)(
    'draws one step with no side preview for ?handle=$handle (JOV-17962)',
    entryProfile => {
      render(
        <OnboardingShell sessionLabel='pending' entryProfile={entryProfile} />
      );
      expect(screen.getByRole('main')).toContainElement(
        screen.getByTestId('onboarding-chat')
      );
      expect(
        screen.queryByRole('complementary', { name: 'Profile Preview' })
      ).toBeNull();
    }
  );

  it('puts Back in the header only while a step offers it (JOV-17962)', async () => {
    const back = vi.fn();
    render(<OnboardingShell sessionLabel='pending' />);
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    act(() => chatProps.current?.onBackChange?.(back));
    await userEvent.click(
      within(screen.getByRole('banner')).getByRole('button', { name: 'Back' })
    );
    const nextBack = vi.fn();
    act(() => chatProps.current?.onBackChange?.(nextBack));
    await userEvent.click(screen.getByTestId('onboarding-step-back'));
    expect(nextBack).toHaveBeenCalledOnce();
    expect(back).toHaveBeenCalledOnce();
    act(() => chatProps.current?.onBackChange?.(null));
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('retries claim after a completed turn while retaining sign-in access', async () => {
    render(<OnboardingShell sessionLabel='anonymous' />);
    expect(claimState.trigger).toBe(0);
    act(() => chatProps.current?.onConversationActivity());
    expect(claimState.trigger).toBe(1);
    await openOptions();
    expect(screen.getByRole('menuitem', { name: 'Sign in' })).toBeVisible();
  });

  it('re-runs the claim when the signed-in card saves a missing link (JOV-17919)', () => {
    render(<OnboardingShell sessionLabel='anonymous' />);
    fireEvent.click(screen.getByRole('button', { name: 'Mock Save Request' }));
    expect(claimState.trigger).toBe(1);
  });

  it('restores owned history without redirecting and retries the existing claim after a genuine turn', () => {
    render(
      <OnboardingShell
        sessionLabel='saved'
        isSignedIn
        resumeOwnedConversation
      />
    );
    expect(claimState.trigger).toBe(0);
    expect(claimState.enabled).toBe(false);

    act(() => chatProps.current?.onConversationActivity());

    expect(claimState.trigger).toBe(1);
    expect(claimState.enabled).toBe(true);
  });

  // Reloading after OTP handoff restores an owned transcript ending in a
  // terminal decision; claim on mount so idempotent recovery returns the receipt.
  it.each(['waitlist', 'instant_access'] as const)(
    'claims on mount when a restored owned transcript already ends in a %s decision',
    kind => {
      render(
        <OnboardingShell
          sessionLabel='saved'
          isSignedIn
          resumeOwnedConversation
          initialMessages={nextStepTranscript(kind)}
        />
      );

      expect(claimState.trigger).toBe(0);
      expect(claimState.enabled).toBe(true);
    }
  );

  it('shows the saved waitlist state without replaying the claim', () => {
    claimState.value = 'idle';
    render(
      <OnboardingShell
        sessionLabel='saved'
        isSignedIn
        resumeOwnedConversation
        hasSavedWaitlistRequest
        initialMessages={nextStepTranscript('waitlist')}
      />
    );
    expect(screen.queryByTestId('onboarding-chat')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Checking your address'
    );
  });

  it('keeps claim disabled while signed out even after conversation activity', () => {
    render(<OnboardingShell sessionLabel='anonymous' />);
    act(() => chatProps.current?.onConversationActivity());
    expect(claimState.enabled).toBe(false);
  });

  it('keeps a restored owned transcript without a terminal decision quiet until a genuine turn', () => {
    track.mockClear();
    render(
      <OnboardingShell
        sessionLabel='saved'
        isSignedIn
        resumeOwnedConversation
        initialMessages={nextStepTranscript('needs_more_info')}
      />
    );

    expect(track).not.toHaveBeenCalledWith(
      'onboarding_started',
      expect.anything()
    );
    expect(claimState.enabled).toBe(false);
  });

  it('clears a rejected challenge token and keeps a fresh verification action available', () => {
    render(<OnboardingShell sessionLabel='anonymous' />);
    act(() => chatProps.current?.onTurnstileRequired('Verify before sending'));
    expect(turnstileProps.current?.instruction).toBe('Verify before sending');
    expect(turnstileProps.current?.focusSignal).toBe(1);
    act(() => turnstileProps.current?.onToken('verified-test-token'));
    expect(chatProps.current?.turnstileToken).toBe('verified-test-token');
    expect(turnstileProps.current?.instruction).toBeNull();
    act(() => chatProps.current?.onTurnstileRejected());
    expect(chatProps.current?.turnstileToken).toBeNull();
    expect(turnstileProps.current?.resetSignal).toBe(1);
    expect(turnstileProps.current?.focusSignal).toBe(2);
    expect(turnstileProps.current?.instruction).toBe(
      'One quick check before we send'
    );
  });
});

describe('OnboardingShell browser back (JOV-18766)', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/start');
  });

  it('the browser Back goes one step back while a step has a way back', () => {
    render(<OnboardingShell sessionLabel='pending' />);
    expect(chatProps.current?.onBackChange).toBeTypeOf('function');

    const stepBack = vi.fn();
    act(() => chatProps.current?.onBackChange?.(stepBack));
    expect(screen.getByTestId('onboarding-step-back')).toBeInTheDocument();
    expect(isOnboardingStepGuardState(window.history.state)).toBe(true);

    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    expect(stepBack).toHaveBeenCalledTimes(1);
    expect(isOnboardingStepGuardState(window.history.state)).toBe(true);
  });

  it('the browser Back still leaves from the first step', () => {
    render(<OnboardingShell sessionLabel='pending' />);
    expect(screen.queryByTestId('onboarding-step-back')).toBeNull();
    expect(isOnboardingStepGuardState(window.history.state)).toBe(false);

    expect(() =>
      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      })
    ).not.toThrow();
    expect(isOnboardingStepGuardState(window.history.state)).toBe(false);
  });
});

const MEGARAN_ENTRY = {
  status: 'claimable',
  handle: 'megaran',
  displayName: 'Mega Ran',
  avatarUrl: 'https://blob.example.com/a.png',
  spotifyId: null,
  spotifyUrl: null,
  genres: ['hip hop'],
  socialLinks: ['https://instagram.com/megaran'],
  linkPlatforms: ['instagram'],
  linkCount: 1,
} as const;
