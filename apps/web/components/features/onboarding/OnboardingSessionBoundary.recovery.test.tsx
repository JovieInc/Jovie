import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnboardingShellProps } from './OnboardingShell';

const mocks = vi.hoisted(() => ({
  auth: {
    isLoaded: true,
    isSignedIn: false,
    userId: null as string | null,
    signOut: vi.fn(),
  },
  fetch: vi.fn(),
  router: { replace: vi.fn() },
}));
vi.mock('@/hooks/useJovieAuth', () => ({ useJovieAuth: () => mocks.auth }));
vi.mock('next/navigation', () => ({
  useRouter: () => mocks.router,
  usePathname: () => '/start',
}));
vi.mock('./OnboardingShell', () => ({
  ONBOARDING_FRAME_CLASS: 'onboarding-frame',
  OnboardingShell: (props: OnboardingShellProps) => (
    <section aria-label='Saved conversation'>
      <label htmlFor='recovery-draft'>Message</label>
      <input id='recovery-draft' disabled={props.actionPending} />
      {props.actionError ? <p role='alert'>{props.actionError}</p> : null}
    </section>
  ),
}));

import { OnboardingSessionBoundary } from './OnboardingSessionBoundary';

const snapshot = (identityId: string | null) =>
  Response.json({
    identityId,
    conversationId: 'saved',
    owned: Boolean(identityId),
    messages: [],
  });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(mocks.auth, {
    isLoaded: true,
    isSignedIn: false,
    userId: null,
  });
  vi.stubGlobal('fetch', mocks.fetch);
});

afterEach(() => vi.unstubAllGlobals());

describe('conversation recovery without losing the current work', () => {
  it('retains the mounted draft through an unresolved retry and repeated link failures', async () => {
    mocks.fetch.mockResolvedValueOnce(snapshot(null));
    const view = render(<OnboardingSessionBoundary sessionLabel='recovery' />);
    const draft = await screen.findByRole('textbox', { name: 'Message' });
    fireEvent.change(draft, { target: { value: 'The message I was writing' } });
    mocks.fetch.mockRejectedValue(new TypeError('offline'));
    Object.assign(mocks.auth, { isSignedIn: true, userId: 'account-a' });
    view.rerender(<OnboardingSessionBoundary sessionLabel='recovery' />);
    const retry = await screen.findByTestId('onboarding-link-restore-retry');
    let finish!: (response: Response) => void;
    mocks.fetch.mockReturnValueOnce(
      new Promise<Response>(resolve => {
        finish = resolve;
      })
    );
    fireEvent.click(retry);
    expect(screen.getByRole('textbox', { name: 'Message' })).toBe(draft);
    expect(draft).toHaveValue('The message I was writing');
    expect(draft).toBeDisabled();
    expect(screen.queryByTestId('onboarding-session-boundary')).toBeNull();
    mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await act(async () => finish(new Response(null, { status: 503 })));
    expect(
      await screen.findByTestId('onboarding-link-restore-retry')
    ).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBe(draft);
    expect(draft).toHaveValue('The message I was writing');
    mocks.fetch.mockResolvedValueOnce(snapshot('account-a'));
    fireEvent.click(screen.getByTestId('onboarding-link-restore-retry'));
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Message' })).toBeEnabled()
    );
  });

  it('does not keep the anonymous handoff visible when a different account replaces its target', async () => {
    mocks.fetch.mockResolvedValueOnce(snapshot(null));
    const view = render(<OnboardingSessionBoundary sessionLabel='recovery' />);
    await screen.findByRole('region', { name: 'Saved conversation' });
    mocks.fetch.mockReturnValue(new Promise<Response>(() => {}));
    Object.assign(mocks.auth, { isSignedIn: true, userId: 'account-a' });
    view.rerender(<OnboardingSessionBoundary sessionLabel='recovery' />);
    expect(
      screen.getByRole('region', { name: 'Saved conversation' })
    ).toBeVisible();
    mocks.auth.userId = 'account-b';
    view.rerender(<OnboardingSessionBoundary sessionLabel='recovery' />);
    expect(
      screen.queryByRole('region', { name: 'Saved conversation' })
    ).toBeNull();
  });

  it('follows the canonical current-account destination without reopening its onboarding transcript', async () => {
    Object.assign(mocks.auth, { isSignedIn: true, userId: 'account-a' });
    mocks.fetch.mockResolvedValueOnce(
      Response.json(
        {
          errorCode: 'ONBOARDING_ACCESS_CHANGED',
          identityId: 'account-a',
          redirectTo: '/app',
        },
        { status: 403 }
      )
    );
    render(<OnboardingSessionBoundary sessionLabel='recovery' />);
    await waitFor(() =>
      expect(mocks.router.replace).toHaveBeenCalledExactlyOnceWith('/app')
    );
    expect(
      screen.queryByRole('region', { name: 'Saved conversation' })
    ).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    { identityId: 'account-b', redirectTo: '/app' },
    { identityId: 'account-a', redirectTo: 'https://other.example' },
    { identityId: 'account-a', redirectTo: '//other.example' },
    { identityId: 'account-a', redirectTo: 'javascript:alert(1)' },
    { identityId: 'account-a', redirectTo: '/app?next=https://other.example' },
  ])(
    'rejects a mismatched identity or noncanonical redirect %j',
    async body => {
      Object.assign(mocks.auth, { isSignedIn: true, userId: 'account-a' });
      mocks.fetch.mockResolvedValueOnce(
        Response.json(
          {
            errorCode: 'ONBOARDING_ACCESS_CHANGED',
            ...body,
          },
          { status: 403 }
        )
      );
      render(<OnboardingSessionBoundary sessionLabel='recovery' />);
      expect(await screen.findByRole('alert')).toBeVisible();
      expect(mocks.router.replace).not.toHaveBeenCalled();
      expect(
        screen.queryByRole('region', { name: 'Saved conversation' })
      ).toBeNull();
    }
  );
});
