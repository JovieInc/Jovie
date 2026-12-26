import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPlanIntent, getPlanIntentRecord } from '@/lib/auth/plan-intent';
import type { OnboardingShellProps } from './OnboardingShell';

const mocks = vi.hoisted(() => ({
  auth: {
    isLoaded: true,
    isSignedIn: true,
    userId: 'account-a' as string | null,
    signOut: vi.fn(),
  },
  fetch: vi.fn(),
  shell: vi.fn(),
  router: { replace: vi.fn() },
}));
vi.mock('@/hooks/useJovieAuth', () => ({ useJovieAuth: () => mocks.auth }));
vi.mock('next/navigation', () => ({
  useRouter: () => mocks.router,
  usePathname: () => '/start',
}));
vi.mock('./OnboardingShell', () => ({
  ONBOARDING_FRAME_CLASS: 'onboarding-frame',
  OnboardingShell: (props: OnboardingShellProps) => {
    mocks.shell(props);
    return (
      <div>
        <span data-testid='history'>
          {props.initialMessages
            ?.map(m =>
              m.parts.map(p => (p.type === 'text' ? p.text : '')).join('')
            )
            .join('|')}
        </span>
        <span data-testid='handoff'>{props.starterHandoff?.prompt}</span>
        <button
          type='button'
          onClick={props.onRestart}
          disabled={props.actionPending || props.controlsDisabled}
        >
          Start over
        </button>
        <button type='button' onClick={props.onLogout}>
          Log out
        </button>
        {props.actionError ? <p role='alert'>{props.actionError}</p> : null}
      </div>
    );
  },
}));

import { OnboardingSessionBoundary } from './OnboardingSessionBoundary';

const history: UIMessage[] = [
  {
    id: 'saved-user',
    role: 'user',
    parts: [{ type: 'text', text: 'Saved artist progress' }],
  },
];
function snapshot(
  identityId: string | null = 'account-a',
  messages = history,
  owned = true
) {
  return Response.json({
    identityId,
    conversationId: messages.length ? 'conversation-a' : null,
    owned,
    messages,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.isLoaded = true;
  mocks.auth.isSignedIn = true;
  mocks.auth.userId = 'account-a';
  mocks.fetch.mockResolvedValue(snapshot());
  vi.stubGlobal('fetch', mocks.fetch);
});

describe('onboarding identity boundary', () => {
  it('keeps plan intent on restore', async ({ onTestFinished }) => {
    onTestFinished(clearPlanIntent);
    const offer = { plan: 'pro', interval: 'month', artist: null } as const;
    render(
      <OnboardingSessionBoundary sessionLabel='pending' offerHandoff={offer} />
    );
    await screen.findByText('Saved artist progress');
    expect(getPlanIntentRecord()).toEqual(offer);
  });
  it('mounts the chat only after durable history is read and suppresses stale starter intent', async () => {
    let resolve!: (response: Response) => void;
    mocks.fetch.mockReturnValue(
      new Promise<Response>(r => {
        resolve = r;
      })
    );
    render(
      <OnboardingSessionBoundary
        sessionLabel='pending'
        intentId='old-intent'
        starterHandoff={{ kind: 'prompt', prompt: 'Old starter' }}
      />
    );
    expect(mocks.shell).not.toHaveBeenCalled();
    await act(async () => resolve(snapshot()));
    expect(screen.getByTestId('history')).toHaveTextContent(
      'Saved artist progress'
    );
    expect(mocks.shell.mock.lastCall?.[0]).toMatchObject({
      conversationId: 'conversation-a',
      resumeOwnedConversation: true,
      intentId: undefined,
      starterHandoff: null,
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.fetch.mock.calls[0][0]).toBe('/api/onboarding/conversation');
  });
  it('hides old history immediately on account switch and ignores the former account response', async () => {
    const { rerender } = render(
      <OnboardingSessionBoundary sessionLabel='pending' />
    );
    await screen.findByText('Saved artist progress');
    let resolve!: (response: Response) => void;
    mocks.fetch.mockReturnValue(
      new Promise<Response>(r => {
        resolve = r;
      })
    );
    mocks.auth.userId = 'account-b';
    rerender(<OnboardingSessionBoundary sessionLabel='pending' />);
    expect(screen.queryByText('Saved artist progress')).toBeNull();
    await act(async () => resolve(snapshot('account-a')));
    expect(screen.queryByText('Saved artist progress')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'could not be restored'
    );
  });
  it('holds the in-tab anonymous chat while sign-up links it, instead of a blank restore screen', async () => {
    mocks.auth.isSignedIn = false;
    mocks.auth.userId = null;
    mocks.fetch.mockResolvedValue(snapshot(null, history, false));
    const { rerender } = render(
      <OnboardingSessionBoundary sessionLabel='pending' />
    );
    await screen.findByText('Saved artist progress');
    let resolve!: (response: Response) => void;
    mocks.fetch.mockReturnValue(
      new Promise<Response>(r => {
        resolve = r;
      })
    );
    mocks.auth.isSignedIn = true;
    mocks.auth.userId = 'account-a';
    rerender(<OnboardingSessionBoundary sessionLabel='pending' />);
    // Same conversation stays on screen, frozen; no blank restore state.
    expect(screen.getByTestId('history')).toHaveTextContent(
      'Saved artist progress'
    );
    expect(screen.queryByTestId('onboarding-session-boundary')).toBeNull();
    expect(screen.getByRole('button', { name: 'Start over' })).toBeDisabled();
    await act(async () => resolve(snapshot('account-a')));
    expect(mocks.shell.mock.lastCall?.[0]).toMatchObject({
      isSignedIn: true,
      conversationId: 'conversation-a',
    });
  });

  it('keeps the frozen Keep when account-link restore aborts, with honest retry (ONB-52 / JOV-14959)', async () => {
    mocks.auth.isSignedIn = false;
    mocks.auth.userId = null;
    mocks.fetch.mockResolvedValue(snapshot(null, history, false));
    const { rerender } = render(
      <OnboardingSessionBoundary sessionLabel='pending' />
    );
    await screen.findByText('Saved artist progress');
    mocks.fetch.mockRejectedValueOnce(
      new DOMException('The operation was aborted.', 'AbortError')
    );
    mocks.auth.isSignedIn = true;
    mocks.auth.userId = 'account-a';
    rerender(<OnboardingSessionBoundary sessionLabel='pending' />);
    // Freeze survives: Keep history still painted, not cold restore alert.
    expect(
      await screen.findByText(
        /could not link this conversation to your account/i
      )
    ).toBeVisible();
    expect(screen.getByTestId('history')).toHaveTextContent(
      'Saved artist progress'
    );
    expect(screen.queryByTestId('onboarding-session-boundary')).toBeNull();
    const retry = screen.getByTestId('onboarding-link-restore-retry');
    expect(retry).toBeVisible();
    mocks.fetch.mockResolvedValue(snapshot('account-a'));
    fireEvent.click(retry);
    await waitFor(() =>
      expect(mocks.shell.mock.lastCall?.[0]).toMatchObject({
        isSignedIn: true,
        conversationId: 'conversation-a',
      })
    );
  });

  it('keeps the frozen Keep when account-link restore hits a network error', async () => {
    mocks.auth.isSignedIn = false;
    mocks.auth.userId = null;
    mocks.fetch.mockResolvedValue(snapshot(null, history, false));
    const { rerender } = render(
      <OnboardingSessionBoundary sessionLabel='pending' />
    );
    await screen.findByText('Saved artist progress');
    mocks.fetch.mockRejectedValue(new TypeError('fetch failed'));
    mocks.auth.isSignedIn = true;
    mocks.auth.userId = 'account-a';
    rerender(<OnboardingSessionBoundary sessionLabel='pending' />);
    expect(
      await screen.findByText(
        /could not link this conversation to your account/i
      )
    ).toBeVisible();
    expect(screen.getByTestId('history')).toHaveTextContent(
      'Saved artist progress'
    );
    expect(screen.getByTestId('onboarding-link-restore-retry')).toBeVisible();
  });

  it('still shows cold restore failure when a signed-in restore aborts without a frozen Keep', async () => {
    mocks.fetch.mockRejectedValueOnce(
      new DOMException('The operation was aborted.', 'AbortError')
    );
    render(<OnboardingSessionBoundary sessionLabel='pending' />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be restored'
    );
    expect(screen.getByTestId('onboarding-session-boundary')).toHaveAttribute(
      'data-restore-error',
      'restore-abort'
    );
  });

  it('waits for auth for at most ten seconds, then opens a blank step without reading history', ({
    onTestFinished,
  }) => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    mocks.auth.isLoaded = false;
    mocks.auth.isSignedIn = false;
    render(<OnboardingSessionBoundary sessionLabel='pending' />);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.shell).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Restoring your conversation…',
      })
    ).toBeVisible();
    act(() => vi.advanceTimersByTime(10_000));
    expect(mocks.shell.mock.lastCall?.[0]).toMatchObject({
      initialMessages: [],
      conversationId: null,
      isSignedIn: false,
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it('restores on the same canvas the steps paint onto', () => {
    mocks.auth.isLoaded = false;
    const { container } = render(
      <OnboardingSessionBoundary sessionLabel='pending' />
    );
    const frame = container.querySelector(
      '[data-testid="onboarding-step-frame"]'
    );
    expect(frame).not.toBeNull();
    expect(
      frame?.querySelector('main [data-testid="onboarding-session-boundary"]')
    ).not.toBeNull();
    expect(container.querySelector('#main-content')).toBeNull();
  });
  it('keeps an actual empty anonymous entry available for a new homepage handoff', async () => {
    mocks.auth.userId = null;
    mocks.auth.isSignedIn = false;
    mocks.fetch.mockResolvedValue(snapshot(null, [], false));
    render(
      <OnboardingSessionBoundary
        sessionLabel='pending'
        starterHandoff={{ kind: 'prompt', prompt: 'New starter' }}
      />
    );
    expect(await screen.findByText('New starter')).toBeTruthy();
  });
  it('starts over explicitly, removes the URL handoff, and reads the fresh context', async () => {
    mocks.fetch
      .mockResolvedValueOnce(snapshot())
      .mockResolvedValueOnce(Response.json({ success: true }))
      .mockResolvedValueOnce(snapshot('account-a', []));
    globalThis.history.replaceState(null, '', '/start?intent_id=old-intent');
    render(
      <OnboardingSessionBoundary
        sessionLabel='pending'
        starterHandoff={{ kind: 'prompt', prompt: 'Old starter' }}
      />
    );
    await screen.findByText('Saved artist progress');
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(screen.getByTestId('history')).toHaveTextContent('')
    );
    expect(globalThis.location.pathname).toBe('/start');
    expect(globalThis.location.search).toBe('');
    expect(mocks.fetch.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({
        action: 'restart',
        identityId: 'account-a',
        conversationId: 'conversation-a',
      }),
    });
    expect(screen.getByTestId('handoff')).toHaveTextContent('');
  });
  it('restarts in one click when the snapshot conversation id is stale (JOV-10170)', async () => {
    // Fresh visitor: the boundary's snapshot has no conversation id; the
    // chat mints one server-side with the first message. The first Start
    // Over click used to 409 on the stale id, forcing a manual reload plus
    // a second click.
    mocks.fetch
      .mockResolvedValueOnce(snapshot('account-a', [], false))
      .mockResolvedValueOnce(
        Response.json(
          { error: 'Your conversation changed. Reload to continue.' },
          { status: 409 }
        )
      )
      .mockResolvedValueOnce(snapshot('account-a', history, true))
      .mockResolvedValueOnce(Response.json({ success: true }))
      .mockResolvedValueOnce(snapshot('account-a', [], false));
    render(<OnboardingSessionBoundary sessionLabel='pending' />);
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(5));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(mocks.fetch.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({
        action: 'restart',
        identityId: 'account-a',
        conversationId: null,
      }),
    });
    expect(mocks.fetch.mock.calls[3][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({
        action: 'restart',
        identityId: 'account-a',
        conversationId: 'conversation-a',
      }),
    });
    await waitFor(() =>
      expect(screen.getByTestId('history')).toHaveTextContent('')
    );
  });
  it('keeps history and a retryable error when restart fails', async () => {
    mocks.fetch
      .mockResolvedValueOnce(snapshot())
      .mockResolvedValue(Response.json({ error: 'failed' }, { status: 503 }));
    render(<OnboardingSessionBoundary sessionLabel='pending' />);
    await screen.findByText('Saved artist progress');
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not start a new conversation'
    );
    expect(screen.getByTestId('history')).toHaveTextContent(
      'Saved artist progress'
    );
    expect(mocks.fetch).toHaveBeenCalledTimes(3);
  });
  it('clears the onboarding cookie successfully before supported auth logout', async () => {
    mocks.fetch
      .mockResolvedValueOnce(snapshot())
      .mockResolvedValueOnce(Response.json({ success: true }));
    render(<OnboardingSessionBoundary sessionLabel='pending' />);
    await screen.findByText('Saved artist progress');
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    await waitFor(() =>
      expect(mocks.auth.signOut).toHaveBeenCalledWith({ redirectUrl: '/start' })
    );
    expect(mocks.fetch.mock.calls[1][1].body).toContain('"action":"logout"');
  });
  it('exposes an SSR-visible restore-state marker while loading and on failure', async () => {
    mocks.fetch
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'));
    render(<OnboardingSessionBoundary sessionLabel='pending' />);
    const boundary = screen.getByTestId('onboarding-session-boundary');
    expect(boundary).toHaveAttribute('data-restore-state', 'restoring');
    expect(await screen.findByRole('alert')).toBe(boundary);
    expect(boundary).toHaveAttribute('data-restore-state', 'failed');
  });

  it('exposes the restore-failure code and auth state for the nightly stall annotation (JOV-7653)', async () => {
    const unmounts: Array<() => void> = [];
    const renderStalled = async (
      rejection: () => Promise<unknown>,
      auth: Partial<typeof mocks.auth>
    ) => {
      unmounts.pop()?.();
      mocks.fetch.mockReset();
      mocks.fetch.mockImplementation(rejection);
      Object.assign(mocks.auth, auth);
      const mounted = render(
        <OnboardingSessionBoundary sessionLabel='pending' />
      );
      unmounts.push(() => mounted.unmount());
      return await screen.findByRole('alert');
    };

    // HTTP failure surfaces the status.
    let boundary = await renderStalled(
      () => Promise.resolve(Response.json({ error: 'no' }, { status: 503 })),
      { userId: 'account-a' }
    );
    expect(boundary).toHaveAttribute('data-restore-error', 'status:503');

    // Identity mismatch (client anonymous vs server session) is distinct.
    boundary = await renderStalled(
      () =>
        Promise.resolve(
          Response.json({
            identityId: 'account-a',
            conversationId: null,
            owned: false,
            messages: [],
          })
        ),
      { userId: null }
    );
    expect(boundary).toHaveAttribute('data-restore-error', 'invalid-restore');
    expect(boundary).toHaveAttribute('data-auth-state', 'anonymous');

    // Network failure is distinct from a parsed error response.
    boundary = await renderStalled(
      () => Promise.reject(new TypeError('fetch failed')),
      { userId: 'account-a' }
    );
    expect(boundary).toHaveAttribute('data-restore-error', 'restore-network');
    expect(boundary).toHaveAttribute('data-auth-state', 'signed-in');

    unmounts.pop()?.();
  });
  it('offers restoration retry without fabricating a fresh onboarding flow', async () => {
    mocks.fetch
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(snapshot());
    render(<OnboardingSessionBoundary sessionLabel='pending' />);
    const retry = await screen.findByRole('button', { name: 'Try Again' });
    expect(mocks.shell).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await screen.findByText('Saved artist progress');
  });
  it.each(['/app', '/unavailable', '/error/user-creation-failed'])(
    'rejects a decorated recovery URL, then follows canonical %s on explicit retry',
    async destination => {
      const changedAccess = {
        errorCode: 'ONBOARDING_ACCESS_CHANGED',
        identityId: 'account-a',
      };
      mocks.fetch
        .mockResolvedValueOnce(
          Response.json(
            {
              ...changedAccess,
              redirectTo: `${destination}?next=https://other.example`,
            },
            { status: 403 }
          )
        )
        .mockResolvedValueOnce(
          Response.json(
            { ...changedAccess, redirectTo: destination },
            { status: 403 }
          )
        );
      render(<OnboardingSessionBoundary sessionLabel='pending' />);
      expect(await screen.findByRole('alert')).toHaveAttribute(
        'data-restore-error',
        'status:403'
      );
      expect(mocks.router.replace).not.toHaveBeenCalled();
      expect(mocks.shell).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
      await waitFor(() =>
        expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith(
          destination
        )
      );
      expect(mocks.shell).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).toBeNull();
    }
  );
});
