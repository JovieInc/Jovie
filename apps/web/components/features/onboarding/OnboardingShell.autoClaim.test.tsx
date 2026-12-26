import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage } from 'ai';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: {
    isLoaded: true,
    isSignedIn: true,
    userId: 'account-a' as string | null,
    signOut: vi.fn(),
  },
  fetch: vi.fn(),
  router: { replace: vi.fn() },
}));

vi.mock('@/hooks/useJovieAuth', () => ({ useJovieAuth: () => mocks.auth }));
vi.mock('@/hooks/useClerkSafe', () => ({ useAuthSafe: () => mocks.auth }));
vi.mock('next/navigation', () => ({ useRouter: () => mocks.router }));
vi.mock('@/components/organisms/AppShellFrame', () => ({
  AppShellFrame: ({ main }: { main: ReactNode }) => <>{main}</>,
}));
vi.mock('@/components/organisms/sidebar', () => ({
  SidebarProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock('./OnboardingProfileRailLazy', () => ({
  OnboardingProfileRail: () => null,
}));
vi.mock('./OnboardingTurnstile', () => ({
  OnboardingTurnstile: () => null,
  isOnboardingTurnstilePanelVisible: () => false,
}));
vi.mock('./OnboardingChat', () => ({
  OnboardingChat: ({
    onConversationActivity,
    interactionDisabled,
  }: {
    onConversationActivity: () => void;
    interactionDisabled?: boolean;
  }) => (
    <>
      <label htmlFor='claim-review-draft'>Message</label>
      <input id='claim-review-draft' disabled={interactionDisabled} />
      <button
        type='button'
        disabled={interactionDisabled}
        onClick={onConversationActivity}
      >
        Complete a new turn
      </button>
    </>
  ),
}));

import { OnboardingSessionBoundary } from './OnboardingSessionBoundary';
import { OnboardingShell } from './OnboardingShell';

function terminalTranscript(kind: 'waitlist' | 'instant_access'): UIMessage[] {
  return [
    {
      id: 'user-turn',
      role: 'user',
      parts: [{ type: 'text', text: 'Keep it' }],
    },
    {
      id: 'decision',
      role: 'assistant',
      parts: [
        {
          type: 'dynamic-tool',
          toolName: 'proposeNextStep',
          toolCallId: 'terminal-step',
          state: 'output-available',
          input: {},
          output: {
            action: 'propose_next_step',
            decision: { kind, rationale: 'Complete interview', score: 1 },
          },
        },
      ],
    },
  ];
}

function claims() {
  return mocks.fetch.mock.calls.filter(
    ([url]) => url === '/api/onboarding/claim'
  );
}

async function finishEffects() {
  await act(async () => {
    await new Promise<void>(resolve => queueMicrotask(resolve));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(mocks.auth, {
    isLoaded: true,
    isSignedIn: true,
    userId: 'account-a',
  });
  mocks.fetch.mockImplementation(async (url: string) =>
    url === '/api/onboarding/conversation'
      ? Response.json({
          identityId: mocks.auth.userId,
          conversationId: `conversation-${mocks.auth.userId}`,
          owned: Boolean(mocks.auth.userId),
          messages: terminalTranscript('waitlist'),
        })
      : Response.json({ claimed: 0 })
  );
  vi.stubGlobal('fetch', mocks.fetch);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queueMicrotask(() => callback(0));
    return 0;
  });
});

afterEach(() => vi.unstubAllGlobals());

describe('saved waitlist review and claim recovery', () => {
  it.each(['network', 'timeout', 'server'] as const)(
    'keeps the actual chat interaction contract frozen after a %s linking failure while Retry stays available',
    async failure => {
      Object.assign(mocks.auth, { isSignedIn: false, userId: null });
      const view = render(
        <OnboardingSessionBoundary sessionLabel='frozen-link' />
      );
      const draft = await screen.findByRole('textbox', { name: 'Message' });
      await userEvent.type(draft, 'An unsent message');
      for (
        let attempt = 0;
        attempt < (failure === 'timeout' ? 1 : 2);
        attempt++
      ) {
        if (failure === 'server')
          mocks.fetch.mockResolvedValueOnce(
            new Response(null, { status: 503 })
          );
        else
          mocks.fetch.mockRejectedValueOnce(
            failure === 'timeout'
              ? new DOMException('Timed out', 'AbortError')
              : new TypeError('offline')
          );
      }
      Object.assign(mocks.auth, { isSignedIn: true, userId: 'account-a' });
      view.rerender(<OnboardingSessionBoundary sessionLabel='frozen-link' />);

      const retry = await screen.findByTestId('onboarding-link-restore-retry');
      expect(retry).toBeEnabled();
      expect(screen.getByRole('textbox', { name: 'Message' })).toBe(draft);
      expect(draft).toBeDisabled();
      expect(
        screen.getByRole('button', { name: 'Complete a new turn' })
      ).toBeDisabled();
      await userEvent.type(draft, ' must not send');
      expect(draft).toHaveValue('An unsent message');
      expect(claims()).toHaveLength(0);

      let finish!: (response: Response) => void;
      mocks.fetch.mockReturnValueOnce(
        new Promise<Response>(resolve => {
          finish = resolve;
        })
      );
      await userEvent.click(retry);
      expect(draft).toBeDisabled();
      await act(async () =>
        finish(
          Response.json({
            identityId: 'account-a',
            conversationId: 'conversation-account-a',
            owned: true,
            messages: [],
          })
        )
      );
      await waitFor(() =>
        expect(screen.getByRole('textbox', { name: 'Message' })).toBeEnabled()
      );
    }
  );

  it.each(['waitlist', 'instant_access'] as const)(
    'does not replay a saved %s receipt on mount, but a new completed turn claims normally',
    async kind => {
      render(
        <OnboardingShell
          sessionLabel='saved'
          isSignedIn
          hasSavedWaitlistRequest
          resumeOwnedConversation
          initialMessages={terminalTranscript(kind)}
        />
      );
      await finishEffects();
      expect(claims()).toHaveLength(0);
      expect(mocks.router.replace).not.toHaveBeenCalled();

      await userEvent.click(
        screen.getByRole('button', { name: 'Complete a new turn' })
      );
      await waitFor(() => expect(claims()).toHaveLength(1));
      expect(claims()[0][1]).toMatchObject({ method: 'POST' });
      expect(mocks.router.replace).not.toHaveBeenCalled();
    }
  );

  it('still recovers a new-account terminal handoff without an existing saved request', async () => {
    render(
      <OnboardingShell
        sessionLabel='new-account'
        isSignedIn
        resumeOwnedConversation
        initialMessages={terminalTranscript('instant_access')}
      />
    );
    await waitFor(() => expect(claims()).toHaveLength(1));
  });

  it('does not claim while signed out even if a saved-request flag and new activity exist', async () => {
    Object.assign(mocks.auth, { isSignedIn: false, userId: null });
    render(
      <OnboardingShell
        sessionLabel='signed-out'
        hasSavedWaitlistRequest
        resumeOwnedConversation
        initialMessages={terminalTranscript('waitlist')}
      />
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Complete a new turn' })
    );
    await finishEffects();
    expect(claims()).toHaveLength(0);
    expect(mocks.router.replace).not.toHaveBeenCalled();
  });

  it.each([401, 403])(
    'keeps server denial %s authoritative after an intentional turn',
    async status => {
      mocks.fetch.mockResolvedValue(
        Response.json(
          {
            claimed: 1,
            alreadyClaimed: true,
            readyForCheckout: true,
            waitlist: {
              entryId: 'untrusted',
              status: 'pending',
              outcome: 'saved',
            },
          },
          { status }
        )
      );
      render(
        <OnboardingShell
          sessionLabel='saved'
          isSignedIn
          hasSavedWaitlistRequest
          resumeOwnedConversation
          initialMessages={terminalTranscript('waitlist')}
        />
      );
      await userEvent.click(
        screen.getByRole('button', { name: 'Complete a new turn' })
      );
      await screen.findByText(
        "We couldn't save your request. Refresh this page to try again."
      );
      expect(claims()).toHaveLength(1);
      expect(mocks.router.replace).not.toHaveBeenCalled();
    }
  );

  it('does not carry account A’s saved-request suppression into account B’s terminal handoff', async () => {
    const props = {
      sessionLabel: 'switch',
      savedWaitlistRequestIdentityId: 'account-a',
    };
    const view = render(<OnboardingSessionBoundary {...props} />);
    await screen.findByRole('button', { name: 'Complete a new turn' });
    await finishEffects();
    expect(claims()).toHaveLength(0);

    mocks.auth.userId = 'account-b';
    view.rerender(<OnboardingSessionBoundary {...props} />);
    await screen.findByRole('button', { name: 'Complete a new turn' });
    await waitFor(() => expect(claims()).toHaveLength(1));
  });

  it('uses the server identity instead of guessing from the first hydrated account', async () => {
    mocks.auth.userId = 'account-b';
    render(
      <OnboardingSessionBoundary
        sessionLabel='hydration-switch'
        savedWaitlistRequestIdentityId='account-a'
      />
    );
    await waitFor(() => expect(claims()).toHaveLength(1));
  });
});
