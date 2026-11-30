import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingChatEmptyIntro } from '@/components/features/onboarding/OnboardingChatEmptyIntro';
import { OnboardingShell } from '@/components/features/onboarding/OnboardingShell';
import { APP_ROUTES } from '@/constants/routes';

vi.mock('@/components/organisms/AppShellFrame', () => ({
  AppShellFrame: ({ main }: { readonly main: ReactNode }) => <>{main}</>,
}));

vi.mock('@/components/organisms/sidebar', () => ({
  SidebarProvider: ({ children }: { readonly children: ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock('@/components/features/onboarding/OnboardingChat', () => ({
  OnboardingChat: ({ headerOverlay }: { readonly headerOverlay?: boolean }) => (
    <div
      data-testid='onboarding-chat'
      data-header-overlay={headerOverlay ? 'true' : 'false'}
    />
  ),
}));

vi.mock('@/components/features/onboarding/OnboardingTurnstile', () => ({
  getBrowserTurnstileHostname: () => 'localhost',
  isOnboardingTurnstilePanelVisible: () => false,
  OnboardingTurnstile: () => null,
  resolveTurnstileSiteKey: () => null,
}));

const claimState = vi.hoisted(() => ({ value: 'idle' }));
vi.mock('@/components/features/onboarding/useOnboardingClaim', () => ({
  useOnboardingClaim: () => claimState.value,
}));

describe('onboarding sign-in placement', () => {
  beforeEach(() => {
    claimState.value = 'idle';
  });

  it('keeps the existing header when async conflict arrives and opens details only on request', () => {
    const { rerender } = render(<OnboardingShell sessionLabel='stable' />);
    const slot = screen.getByTestId('onboarding-identity-recovery-slot');
    const leading = slot.querySelector('[data-header-leading]');
    const actions = slot.querySelector('[data-header-actions]');
    const options = screen.getByRole('button', { name: 'Onboarding options' });
    claimState.value = 'identity-conflict';
    rerender(<OnboardingShell sessionLabel='stable' />);
    expect(screen.getByTestId('onboarding-identity-recovery-slot')).toBe(slot);
    expect(leading).toContainElement(
      screen.getByTestId('onboarding-start-step-rail')
    );
    expect(actions).toContainElement(
      screen.getByRole('button', { name: 'Profile Conflict' })
    );
    expect(actions).toContainElement(options);
    expect(screen.getByRole('button', { name: 'Onboarding options' })).toBe(
      options
    );
    expect(
      screen.queryByRole('link', { name: 'Sign In with Original Account' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Profile Conflict' }));
    expect(
      screen.getByRole('link', { name: 'Sign In with Original Account' })
    ).toBeVisible();
  });

  it('keeps the options trigger in flow above chat and sign-in in its menu', async () => {
    render(<OnboardingShell sessionLabel='pending' />);

    const header = screen.getByTestId('onboarding-sign-in-header');
    const chat = screen.getByTestId('onboarding-chat');
    expect(header).toHaveClass('flex', 'shrink-0', 'justify-end');
    expect(header).not.toHaveClass('absolute');
    expect(
      header.compareDocumentPosition(chat) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    fireEvent.keyDown(
      screen.getByRole('button', { name: 'Onboarding options' }),
      { key: 'ArrowDown' }
    );
    expect(
      await screen.findByRole('menuitem', { name: 'Sign in' })
    ).toHaveAttribute('href', APP_ROUTES.SIGNIN);
  });

  it('keeps sign-in reachable when a taken handle tells the owner to sign in (JOV-7753)', async () => {
    render(
      <OnboardingShell
        sessionLabel='pending'
        entryProfile={{
          status: 'claimed',
          handle: 'tim',
          displayName: 'Tim White',
          avatarUrl: null,
        }}
      />
    );

    fireEvent.keyDown(
      screen.getByRole('button', { name: 'Onboarding options' }),
      { key: 'ArrowDown' }
    );
    expect(
      await screen.findByRole('menuitem', { name: 'Sign in' })
    ).toHaveAttribute('href', APP_ROUTES.SIGNIN);
  });

  it('hides sign-in after the server resolves an authenticated session', () => {
    render(<OnboardingShell sessionLabel='pending' isSignedIn />);

    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });

  it.each([
    ['anonymous', undefined, 'false'],
    ['signed-in', true, 'false'],
  ] as const)(
    'keeps the in-flow header clear of the transcript while %s',
    (_label, isSignedIn, expected) => {
      render(
        <OnboardingShell sessionLabel='pending' isSignedIn={isSignedIn} />
      );

      expect(screen.getByTestId('onboarding-chat')).toHaveAttribute(
        'data-header-overlay',
        expected
      );
    }
  );

  it('keeps the taken-handle intro free of a second sign-in control (JOV-7753)', () => {
    render(
      <OnboardingChatEmptyIntro
        mode='handle_entry'
        entryProfile={{
          status: 'claimed',
          handle: 'tim',
          displayName: 'Tim White',
          avatarUrl: null,
        }}
        onTryAnotherName={() => {}}
      />
    );

    // The shell header owns Sign in; the intro offers the other next step.
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Try Another Name' })
    ).toBeInTheDocument();
  });

  it('removes the centered duplicate and starter rail from the blank entry', () => {
    render(<OnboardingChatEmptyIntro mode='blank' />);

    expect(screen.queryByText('Already have an account?')).toBeNull();
    expect(screen.queryByTestId('onboarding-sign-in-skip')).toBeNull();
    expect(screen.queryByTestId('onboarding-starter-suggestions')).toBeNull();
  });

  it('keeps the blank-entry headline at the quiet Linear scale (glm/auth-focal-polish)', () => {
    render(<OnboardingChatEmptyIntro mode='blank' />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveClass('text-lg');
    expect(heading).toHaveClass('font-medium');
    expect(heading.className).not.toContain('text-2xl');
    expect(heading.className).not.toContain('font-semibold');
  });

  it.each(['prompt_handoff', 'spotify_handoff'] as const)(
    'keeps the %s intro free of verification theater (JOV-3379)',
    mode => {
      const { container } = render(<OnboardingChatEmptyIntro mode={mode} />);

      expect(container.textContent ?? '').not.toMatch(
        /verif|browser check|human/i
      );
      expect(screen.queryByText('Your message is on its way.')).toBeNull();
      expect(
        screen.getByRole('heading', { name: 'Your first message' })
      ).toBeTruthy();
    }
  );
});
