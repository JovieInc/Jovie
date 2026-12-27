import { act, render, screen } from '@testing-library/react';
import type { UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
}));
vi.mock('@/hooks/useJovieAuth', () => ({ useJovieAuth: () => mocks.auth }));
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
      </div>
    );
  },
}));

import { OnboardingSessionBoundary } from './OnboardingSessionBoundary';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.isLoaded = true;
  mocks.auth.isSignedIn = true;
  mocks.auth.userId = 'account-a';
  mocks.fetch.mockResolvedValue(
    Response.json({
      identityId: 'account-a',
      conversationId: 'conversation-a',
      owned: true,
      messages: [
        {
          id: 'saved-user',
          role: 'user',
          parts: [{ type: 'text', text: 'Saved artist progress' }],
        },
      ],
    })
  );
  vi.stubGlobal('fetch', mocks.fetch);
});

describe('server-seeded first visit', () => {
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
  const seed = {
    identityId: null,
    conversationId: null,
    owned: false,
    messages: [] as UIMessage[],
  };

  it('paints the chat before auth loads and without fetching an empty snapshot', () => {
    mocks.auth.isLoaded = false;
    mocks.auth.isSignedIn = false;
    mocks.auth.userId = null;
    render(
      <OnboardingSessionBoundary
        sessionLabel='pending'
        initialSnapshot={seed}
      />
    );
    expect(mocks.shell).toHaveBeenCalled();
    expect(screen.queryByText('Restoring your conversation…')).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('keeps the starter handoff for the seeded first visit', () => {
    mocks.auth.isLoaded = true;
    mocks.auth.isSignedIn = false;
    mocks.auth.userId = null;
    render(
      <OnboardingSessionBoundary
        sessionLabel='pending'
        starterHandoff={{ kind: 'prompt', prompt: 'Hello from home' }}
        initialSnapshot={seed}
      />
    );
    expect(screen.getByTestId('handoff')).toHaveTextContent('Hello from home');
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('discards the seed and restores from the server when the client is signed in', async () => {
    mocks.auth.isLoaded = true;
    mocks.auth.userId = 'account-a';
    render(
      <OnboardingSessionBoundary
        sessionLabel='pending'
        initialSnapshot={seed}
      />
    );
    await screen.findByText('Saved artist progress');
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
});
