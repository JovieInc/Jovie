import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { OnboardingProfilePeekStrip } from './OnboardingProfilePeekStrip';
import { OnboardingShell } from './OnboardingShell';
import {
  EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  type OnboardingProfileBuilderState,
} from './onboardingProfileRailState';

const viewport = vi.hoisted(() => ({ mobile: true }));
vi.mock('@/hooks/useBreakpoint', () => ({
  useBreakpointDown: () => viewport.mobile,
}));
vi.mock('@/lib/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));
vi.mock('@/components/organisms/AppShellFrame', () => ({
  AppShellFrame: ({
    main,
    rightPanel,
  }: {
    main: ReactNode;
    rightPanel?: ReactNode;
  }) => (
    <>
      <main>{main}</main>
      <div data-testid='shell-right-panel'>{rightPanel}</div>
    </>
  ),
}));
vi.mock('@/components/organisms/sidebar', () => ({
  SidebarProvider: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('./useOnboardingClaim', () => ({ useOnboardingClaim: () => 'idle' }));
// Exercise the real rail; its standalone lazy suite certifies chunk loading.
vi.mock('./OnboardingProfileRailLazy', async () =>
  vi.importActual('./OnboardingProfileRail')
);
vi.mock('./OnboardingTurnstile', () => ({
  OnboardingTurnstile: () => null,
  isOnboardingTurnstilePanelVisible: () => false,
}));
vi.mock('./OnboardingChat', () => ({
  OnboardingChat: ({
    onProfileBuilderChange,
    profilePeekState,
  }: {
    onProfileBuilderChange: (state: OnboardingProfileBuilderState) => void;
    profilePeekState: OnboardingProfileBuilderState;
  }) => {
    useEffect(() => onProfileBuilderChange(PROFILE), [onProfileBuilderChange]);
    return (
      <div data-testid='chat-context'>
        <OnboardingProfilePeekStrip state={profilePeekState} />
        <label htmlFor='draft-message'>Chat message</label>
        <input id='draft-message' defaultValue='Keep my draft' />
      </div>
    );
  },
}));

const PROFILE: OnboardingProfileBuilderState = {
  ...EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  artistConfirmed: true,
  handle: 'testartist',
  artist: {
    id: 'artist-1',
    name: 'Test Artist',
    url: 'https://open.spotify.com/artist/artist-1',
    catalog: {
      total: 1,
      releases: [
        {
          id: 'release-1',
          title: 'First Light',
          releaseType: 'single',
          releaseDate: '2026-08-14',
          artworkUrl: 'https://i.scdn.co/image/release',
          spotifyUrl: 'https://open.spotify.com/album/release1',
        },
      ],
    },
  },
};

function renderShell() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <OnboardingShell sessionLabel='preview-test' />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

describe('OnboardingProfilePreviewDrawer', () => {
  beforeEach(() => {
    viewport.mobile = true;
  });
  afterEach(() => {
    document.documentElement.style.removeProperty('font-size');
  });

  it.each(['Escape', 'Close'] as const)(
    'opens the actual catalog and returns focus after %s without replacing the draft',
    async dismissal => {
      const user = userEvent.setup();
      renderShell();
      const chat = screen.getByTestId('chat-context');
      const input = screen.getByRole('textbox', { name: 'Chat message' });
      await user.type(input, ' for later');
      const trigger = screen.getByRole('button', {
        name: 'Open Profile Preview',
      });
      expect(
        screen.queryByTestId('onboarding-mobile-profile-preview')
      ).toBeNull();
      const reservedRail = await screen.findByTestId('onboarding-profile-rail');
      if (dismissal === 'Escape') {
        trigger.focus();
        await user.keyboard('{Enter}');
      } else await user.click(trigger);
      const drawer = await screen.findByRole('dialog', {
        name: 'Profile Preview',
      });
      expect(drawer).toHaveAttribute(
        'id',
        trigger.getAttribute('aria-controls')
      );
      expect(drawer).toHaveAttribute('aria-modal', 'true');
      expect(drawer).toHaveAttribute('data-rail-phase', 'open');
      expect(
        within(drawer).getByTestId('onboarding-profile-rail-inline')
      ).toHaveAttribute('data-catalog-releases', '1');
      expect(
        within(drawer).getByText('First Light', { exact: true })
      ).toBeVisible();
      const artwork = within(drawer).getByRole('img', {
        name: 'First Light artwork',
      });
      const artworkUrl = new URL(
        artwork.getAttribute('src')!,
        globalThis.location.href
      );
      expect(artworkUrl.searchParams.get('url') ?? artworkUrl.href).toBe(
        'https://i.scdn.co/image/release'
      );
      expect(
        within(drawer).getByRole('button', { name: 'Close' })
      ).toHaveFocus();
      await user.tab({ shift: true });
      expect(drawer).toContainElement(document.activeElement as HTMLElement);
      expect(screen.getByTestId('chat-context')).toBe(chat);
      expect(screen.getByTestId('onboarding-profile-rail')).toBe(reservedRail);
      if (dismissal === 'Escape') await user.keyboard('{Escape}');
      else
        await user.click(within(drawer).getByRole('button', { name: 'Close' }));
      await waitFor(() => expect(trigger).toHaveFocus());
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('textbox', { name: 'Chat message' })).toBe(input);
      expect(input).toHaveValue('Keep my draft for later');
      expect(document.body.style.overflow).not.toBe('hidden');
    }
  );

  it('keeps the inline content available in a compact large-text desktop rail', async () => {
    viewport.mobile = false;
    document.documentElement.style.fontSize = '32px';
    const user = userEvent.setup();
    renderShell();
    const trigger = screen.getByRole('button', {
      name: 'Open Profile Preview',
    });
    await user.click(trigger);
    const drawer = await screen.findByTestId(
      'onboarding-mobile-profile-preview'
    );
    expect(screen.getByTestId('shell-right-panel')).toContainElement(drawer);
    expect(drawer.tagName).toBe('ASIDE');
    const inline = within(drawer).getByTestId('onboarding-profile-rail-inline');
    expect(inline).toHaveAttribute('data-preview-state', 'ready');
    expect(inline).not.toHaveClass('lg:hidden');
    expect(
      within(inline).getByText('First Light', { exact: true })
    ).toBeVisible();
    await user.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('uses the canonical modal accessibility and dismissal surface', async () => {
    renderShell();
    await userEvent.click(
      screen.getByRole('button', { name: 'Open Profile Preview' })
    );
    const drawer = await screen.findByRole('dialog', {
      name: 'Profile Preview',
    });
    expect(drawer).toHaveClass(
      'max-lg:pt-[env(safe-area-inset-top)]',
      'pb-[env(safe-area-inset-bottom)]'
    );
    await expectNoA11yViolations(drawer);
  });
});
