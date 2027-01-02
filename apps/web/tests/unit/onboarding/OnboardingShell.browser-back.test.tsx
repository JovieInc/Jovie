import { act, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingShell } from '@/components/features/onboarding/OnboardingShell';
import { isOnboardingStepGuardState } from '@/components/features/onboarding/useOnboardingBrowserBack';

const capture = vi.hoisted(() => ({
  onBackChange: null as null | ((back: (() => void) | null) => void),
}));

vi.mock('@/components/organisms/AppShellFrame', () => ({
  AppShellFrame: ({ main }: { readonly main: ReactNode }) => <>{main}</>,
}));

vi.mock('@/components/organisms/sidebar', () => ({
  SidebarProvider: ({ children }: { readonly children: ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock('@/components/features/onboarding/OnboardingChat', () => ({
  OnboardingChat: (props: {
    readonly onBackChange?: (back: (() => void) | null) => void;
  }) => {
    capture.onBackChange = props.onBackChange ?? null;
    return <div data-testid='onboarding-chat' />;
  },
}));

vi.mock('@/components/features/onboarding/OnboardingTurnstile', () => ({
  getBrowserTurnstileHostname: () => 'localhost',
  isOnboardingTurnstilePanelVisible: () => false,
  OnboardingTurnstile: () => null,
  resolveTurnstileSiteKey: () => null,
}));

vi.mock('@/components/features/onboarding/useOnboardingClaim', () => ({
  useOnboardingClaim: () => 'idle',
}));

function browserBack() {
  act(() => {
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  });
}

describe('OnboardingShell browser back (JOV-18766)', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/start');
  });

  it('the browser Back goes one step back while a step has a way back', () => {
    render(<OnboardingShell sessionLabel='pending' />);
    expect(capture.onBackChange).toBeTypeOf('function');

    const stepBack = vi.fn();
    act(() => capture.onBackChange?.(stepBack));
    expect(screen.getByTestId('onboarding-step-back')).toBeInTheDocument();
    expect(isOnboardingStepGuardState(window.history.state)).toBe(true);

    browserBack();
    expect(stepBack).toHaveBeenCalledTimes(1);
    expect(isOnboardingStepGuardState(window.history.state)).toBe(true);
  });

  it('the browser Back still leaves from the first step', () => {
    render(<OnboardingShell sessionLabel='pending' />);
    expect(screen.queryByTestId('onboarding-step-back')).toBeNull();
    expect(isOnboardingStepGuardState(window.history.state)).toBe(false);

    expect(() => browserBack()).not.toThrow();
    expect(isOnboardingStepGuardState(window.history.state)).toBe(false);
  });
});
