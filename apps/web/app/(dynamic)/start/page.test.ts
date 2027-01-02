import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  resolveUserState: vi.fn().mockResolvedValue({
    state: 'UNAUTHENTICATED',
    redirectTo: '/signin',
  }),
  getWaitlistAccess: vi.fn(),
  isWaitlistGateEnabled: vi.fn(),
  getSession: vi.fn(),
  resolveSyntheticPassage: vi.fn().mockResolvedValue(null),
  resolveSyntheticPassageToken: vi.fn().mockResolvedValue(null),
  resolveStartEntryProfile: vi.fn().mockResolvedValue(null),
  getCurrentOnboardingSessionId: vi.fn().mockResolvedValue(null),
  // Null gives every headers() call its own object (no cross-test memo).
  requestHeaders: null as Headers | null,
}));

vi.mock('@/lib/onboarding/session', () => ({
  getCurrentOnboardingSessionId: mocks.getCurrentOnboardingSessionId,
}));

vi.mock('next/headers', () => ({
  headers: async () => mocks.requestHeaders ?? new Headers(),
}));

vi.mock('@/lib/auth/better-auth', () => ({
  auth: { api: { getSession: mocks.getSession } },
}));

vi.mock('@/lib/synthetic/passage.server', () => ({
  resolveSyntheticPassage: mocks.resolveSyntheticPassage,
}));

vi.mock('@/lib/onboarding/start-entry-profile.server', () => ({
  resolveStartEntryProfile: mocks.resolveStartEntryProfile,
}));

// The session boundary restores history client-side; this test checks entry props.
vi.mock('@/components/features/onboarding/OnboardingSessionBoundary', () => ({
  OnboardingSessionBoundary: () => null,
}));

vi.mock('@/components/features/referrals/ReferralStartApply', () => ({
  ReferralStartApply: () => null,
}));

vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));

vi.mock('@/lib/auth/gate', async () => ({
  ...(await vi.importActual('@/lib/auth/canonical-user-state')),
  resolveUserState: mocks.resolveUserState,
  getWaitlistAccess: mocks.getWaitlistAccess,
}));

vi.mock('@/lib/waitlist/settings', () => ({
  isWaitlistGateEnabled: mocks.isWaitlistGateEnabled,
}));

const winbackMocks = vi.hoisted(() => ({
  resolveWinbackResumeToken: vi.fn().mockResolvedValue(null),
  recordWinbackResumeClick: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/waitlist/winback-resume.server', () => ({
  resolveWinbackResumeToken: winbackMocks.resolveWinbackResumeToken,
  recordWinbackResumeClick: winbackMocks.recordWinbackResumeClick,
}));

import { getRequestSession } from '@/lib/auth/request-session';
import * as passageTokenServer from '@/lib/synthetic/passage-token.server';
import StartPage from './page';

function onboardingBoundaryProps(
  page: Awaited<ReturnType<typeof StartPage>>
): Record<string, unknown> {
  const raw = page.props.children;
  const nodes = Array.isArray(raw) ? raw : [raw];
  for (const node of nodes) {
    if (
      node &&
      typeof node === 'object' &&
      'props' in node &&
      node.props &&
      typeof node.props === 'object' &&
      'sessionLabel' in node.props
    ) {
      return node.props as Record<string, unknown>;
    }
  }
  throw new Error('OnboardingSessionBoundary not found in StartPage output');
}

describe('StartPage', () => {
  it.each([
    [false, '/onboarding/checkout?plan=pro&interval=month&source=intent'],
    [true, '/app/settings/billing'],
  ] as const)(
    'uses the signup handoff for an active account (paid=%s)',
    async (isPro, path) => {
      mocks.resolveUserState.mockResolvedValueOnce({
        state: 'ACTIVE',
        context: { isPro },
      });
      await expect(
        StartPage({
          searchParams: Promise.resolve({ plan: 'pro', interval: 'month' }),
        })
      ).rejects.toThrow('redirect:' + path);
    }
  );
  it('passes signup intent to anonymous onboarding', async () => {
    const page = await StartPage({
      searchParams: Promise.resolve({ plan: 'pro', interval: 'month' }),
    });
    expect(onboardingBoundaryProps(page)).toMatchObject({
      offerHandoff: { plan: 'pro', interval: 'month' },
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    mocks.requestHeaders = null;
  });

  beforeEach(() => {
    vi.spyOn(
      passageTokenServer,
      'resolveSyntheticPassageToken'
    ).mockImplementation(mocks.resolveSyntheticPassageToken);
    // These entry-property fixtures exercise the open default (Tim,
    // 2026-11-09); the closed kill switch is covered in
    // public-signup-closed.test.tsx.
    vi.stubEnv('FEATURE_PUBLIC_SIGNUP_CLOSED', 'false');
  });
  it('renders the onboarding shell without minting a server-component cookie', async () => {
    const result = await StartPage({ searchParams: Promise.resolve({}) });

    expect(onboardingBoundaryProps(result)).toMatchObject({
      sessionLabel: 'pending',
      requiresTurnstile: false,
    });
  });

  it('seeds an empty snapshot for a visitor with no account and no onboarding cookie', async () => {
    const result = await StartPage({ searchParams: Promise.resolve({}) });

    expect(onboardingBoundaryProps(result).initialSnapshot).toEqual({
      identityId: null,
      conversationId: null,
      owned: false,
      messages: [],
    });
  });

  it('never seeds a snapshot when an onboarding cookie or an account may own history', async () => {
    mocks.getCurrentOnboardingSessionId.mockResolvedValueOnce('session-1');
    const withCookie = await StartPage({ searchParams: Promise.resolve({}) });
    expect(onboardingBoundaryProps(withCookie).initialSnapshot).toBeUndefined();

    mocks.resolveUserState.mockResolvedValueOnce({
      state: 'NEEDS_ONBOARDING',
      context: { email: 'test@example.com' },
    });
    const signedIn = await StartPage({ searchParams: Promise.resolve({}) });
    expect(onboardingBoundaryProps(signedIn).initialSnapshot).toBeUndefined();
  });

  it('passes signed-in state into the chat shell after OTP', async () => {
    mocks.resolveUserState.mockResolvedValueOnce({
      state: 'NEEDS_ONBOARDING',
      context: { email: 'test@example.com' },
    });

    const result = await StartPage({ searchParams: Promise.resolve({}) });

    expect(onboardingBoundaryProps(result).isSignedIn).toBe(true);
  });

  it('passes homepage intent and a validated starter handoff into the shell', async () => {
    const result = await StartPage({
      searchParams: Promise.resolve({
        intent_id: 'intent-1',
        artist_name: 'David Guetta',
        spotify_url: 'https://open.spotify.com/artist/1Cs0zKBU1kc0i8ypK3B9ai',
        starter_prompt: "hey, I'm David Guetta. show me my Spotify.",
      }),
    });

    expect(onboardingBoundaryProps(result)).toMatchObject({
      intentId: 'intent-1',
      sessionLabel: 'pending',
      starterHandoff: {
        artistName: 'David Guetta',
        kind: 'spotify_artist',
        prompt: "hey, I'm David Guetta. show me my Spotify.",
        spotifyUrl: 'https://open.spotify.com/artist/1Cs0zKBU1kc0i8ypK3B9ai',
      },
    });
  });

  it('does not let bare URL params suppress the blank entry state', async () => {
    const result = await StartPage({
      searchParams: Promise.resolve({
        spotify_url: 'https://open.spotify.com/artist/1Cs0zKBU1kc0i8ypK3B9ai',
        url: 'https://example.com/artist',
      }),
    });

    expect(onboardingBoundaryProps(result)).toMatchObject({
      sessionLabel: 'pending',
      starterHandoff: null,
    });
  });

  it('passes the real page behind a handle-only entry into the shell', async () => {
    const entry = { status: 'available', handle: 'megaran' } as const;
    mocks.resolveStartEntryProfile.mockResolvedValueOnce(entry);

    const result = await StartPage({
      searchParams: Promise.resolve({ handle: 'megaran' }),
    });

    expect(mocks.resolveStartEntryProfile).toHaveBeenCalledWith({
      handle: 'megaran',
    });
    expect(onboardingBoundaryProps(result).entryProfile).toEqual(entry);
  });

  it('keeps an explicit starter prompt in charge of an open or claimable handle', async () => {
    mocks.resolveStartEntryProfile.mockResolvedValueOnce({
      status: 'available',
      handle: 'megaran',
    });

    const result = await StartPage({
      searchParams: Promise.resolve({
        handle: 'megaran',
        starter_prompt: 'I want to claim jov.ie/megaran.',
      }),
    });

    expect(onboardingBoundaryProps(result).entryProfile).toBeNull();
    expect(onboardingBoundaryProps(result).starterHandoff).toMatchObject({
      kind: 'prompt',
    });
  });

  it('still reports a taken handle when a starter prompt rides along (JOV-9624)', async () => {
    const entry = {
      status: 'claimed',
      handle: 'tim',
      displayName: 'Tim',
      avatarUrl: null,
    } as const;
    mocks.resolveStartEntryProfile.mockResolvedValueOnce(entry);

    const result = await StartPage({
      searchParams: Promise.resolve({
        handle: 'tim',
        starter_prompt: 'I want my own jov.ie.',
      }),
    });

    expect(onboardingBoundaryProps(result).entryProfile).toEqual(entry);
  });

  it('lets a pending account resume without an advisory waitlist read', async () => {
    mocks.resolveUserState.mockResolvedValueOnce({
      state: 'WAITLIST_PENDING',
      clerkUserId: 'pending-account',
      context: { email: 'pending@example.com' },
    });
    mocks.isWaitlistGateEnabled.mockClear();
    mocks.getWaitlistAccess.mockClear();
    mocks.getWaitlistAccess.mockRejectedValue(new Error('db down'));

    const result = await StartPage({ searchParams: Promise.resolve({}) });

    expect(onboardingBoundaryProps(result).isSignedIn).toBe(true);
    expect(onboardingBoundaryProps(result).savedWaitlistRequestIdentityId).toBe(
      'pending-account'
    );
    expect(mocks.getWaitlistAccess).not.toHaveBeenCalled();
    expect(mocks.isWaitlistGateEnabled).not.toHaveBeenCalled();
  });

  it('keeps resume available when the advisory waitlist gate is unavailable', async () => {
    mocks.resolveUserState.mockResolvedValueOnce({
      state: 'WAITLIST_PENDING',
      context: { email: 'pending@example.com' },
    });
    mocks.isWaitlistGateEnabled.mockClear();
    mocks.getWaitlistAccess.mockClear();
    mocks.isWaitlistGateEnabled.mockRejectedValue(new Error('db down'));

    const result = await StartPage({ searchParams: Promise.resolve({}) });

    expect(onboardingBoundaryProps(result).isSignedIn).toBe(true);
    expect(mocks.isWaitlistGateEnabled).not.toHaveBeenCalled();
    expect(mocks.getWaitlistAccess).not.toHaveBeenCalled();
  });

  describe('synthetic principal test sitekey (JOV-7697)', () => {
    beforeEach(() => vi.stubEnv('ONBOARDING_SYSTEM1_ENGINE', 'off'));

    it('keeps anonymous visitors on the production widget without a session read', async () => {
      mocks.getSession.mockClear();
      const result = await StartPage({ searchParams: Promise.resolve({}) });

      expect(onboardingBoundaryProps(result).turnstileTestMode).toBe(false);
      expect(mocks.getSession).not.toHaveBeenCalled();
    });

    it('mounts the test sitekey for an anonymous canary passage token without consuming it (JOV-9625)', async () => {
      mocks.getSession.mockClear();
      mocks.resolveSyntheticPassageToken.mockResolvedValueOnce({
        actorId: 'prodcert',
      });
      const result = await StartPage({ searchParams: Promise.resolve({}) });

      expect(onboardingBoundaryProps(result).turnstileTestMode).toBe(true);
      expect(mocks.resolveSyntheticPassageToken).toHaveBeenLastCalledWith(
        expect.anything(),
        'onboarding_chat',
        { consume: false }
      );
      expect(mocks.getSession).not.toHaveBeenCalled();
    });

    it('keeps the production widget when the passage token check throws', async () => {
      mocks.resolveSyntheticPassageToken.mockRejectedValueOnce(
        new Error('bad')
      );
      const result = await StartPage({ searchParams: Promise.resolve({}) });
      expect(onboardingBoundaryProps(result).turnstileTestMode).toBe(false);
    });

    it('keeps a signed-in account without passage on the production widget', async () => {
      mocks.resolveUserState.mockResolvedValueOnce({
        state: 'NEEDS_ONBOARDING',
        context: { email: 'artist@band.com' },
      });
      mocks.getSession.mockResolvedValueOnce({ user: { id: 'u1' } });
      mocks.resolveSyntheticPassage.mockResolvedValueOnce(null);

      const result = await StartPage({ searchParams: Promise.resolve({}) });

      expect(onboardingBoundaryProps(result).turnstileTestMode).toBe(false);
    });

    it('mounts the test sitekey for a server-approved synthetic principal', async () => {
      mocks.resolveUserState.mockResolvedValueOnce({
        state: 'NEEDS_ONBOARDING',
        context: { email: 'signup+synthetic-grokbot@canary.example' },
      });
      const session = { user: { id: 'u2' } };
      mocks.getSession.mockResolvedValueOnce(session);
      mocks.resolveSyntheticPassage.mockResolvedValueOnce({
        actorId: 'grokbot',
      });

      const result = await StartPage({ searchParams: Promise.resolve({}) });

      expect(mocks.resolveSyntheticPassage).toHaveBeenCalledWith(
        session,
        'onboarding_chat'
      );
      expect(onboardingBoundaryProps(result).turnstileTestMode).toBe(true);
    });

    it('reuses the session the auth gate already read for this request', async () => {
      // One request: Next returns the same headers() object throughout.
      mocks.requestHeaders = new Headers();
      const session = { user: { id: 'u3' } };
      mocks.getSession.mockReset().mockResolvedValue(session);
      // The gate's own cookie-mode read (resolveUserState is mocked here).
      await getRequestSession();
      mocks.resolveUserState.mockResolvedValueOnce({
        state: 'NEEDS_ONBOARDING',
        context: { email: 'artist@band.com' },
      });

      await StartPage({ searchParams: Promise.resolve({}) });

      expect(mocks.getSession).toHaveBeenCalledOnce();
      expect(mocks.getSession).toHaveBeenCalledWith({
        headers: mocks.requestHeaders,
      });
      expect(mocks.resolveSyntheticPassage).toHaveBeenLastCalledWith(
        session,
        'onboarding_chat'
      );
    });

    it('falls back to the production widget when the passage check throws', async () => {
      mocks.resolveUserState.mockResolvedValueOnce({
        state: 'NEEDS_ONBOARDING',
        context: { email: 'signup+synthetic-grokbot@canary.example' },
      });
      mocks.getSession.mockRejectedValueOnce(new Error('db down'));

      const result = await StartPage({ searchParams: Promise.resolve({}) });

      expect(onboardingBoundaryProps(result).turnstileTestMode).toBe(false);
    });

    it('keeps the production widget when synthetic approval itself fails', async () => {
      mocks.resolveUserState.mockResolvedValueOnce({
        state: 'NEEDS_ONBOARDING',
        context: { email: 'signup+synthetic-grokbot@canary.example' },
      });
      mocks.getSession.mockResolvedValueOnce({ user: { id: 'u2' } });
      mocks.resolveSyntheticPassage.mockRejectedValueOnce(
        new Error('gate down')
      );

      const result = await StartPage({ searchParams: Promise.resolve({}) });

      expect(onboardingBoundaryProps(result).turnstileTestMode).toBe(false);
    });

    it('preserves the handle entry while mounting an approved synthetic widget', async () => {
      const entry = { status: 'available', handle: 'megaran' } as const;
      mocks.resolveStartEntryProfile.mockResolvedValueOnce(entry);
      mocks.resolveUserState.mockResolvedValueOnce({
        state: 'NEEDS_ONBOARDING',
        context: { email: 'signup+synthetic-grokbot@canary.example' },
      });
      mocks.getSession.mockResolvedValueOnce({ user: { id: 'u2' } });
      mocks.resolveSyntheticPassage.mockResolvedValueOnce({
        actorId: 'grokbot',
      });

      const result = await StartPage({
        searchParams: Promise.resolve({ handle: 'megaran' }),
      });

      expect(onboardingBoundaryProps(result).entryProfile).toEqual(entry);
      expect(onboardingBoundaryProps(result).turnstileTestMode).toBe(true);
    });
  });

  // LCP guard: a loading.tsx makes Next stream the real page behind a Suspense
  // boundary that React reveals from a throttled inline script, so the visible
  // heading painted 2.3s+ late and read 7.9s in the throttled-mobile entry gate
  // (apps/web/performance-entry-budgets.json, budget 4000ms). Keep the heading
  // in the first HTML instead.
  it('has no loading.tsx, so the LCP heading is in the first HTML', () => {
    expect(existsSync(path.join(__dirname, 'loading.tsx'))).toBe(false);
  });
});

describe('StartPage winback resume', () => {
  afterEach(() => {
    winbackMocks.resolveWinbackResumeToken.mockReset();
    winbackMocks.recordWinbackResumeClick.mockClear();
  });

  it('lands a valid winback resume token in setup while public signup is closed', async () => {
    vi.stubEnv('FEATURE_PUBLIC_SIGNUP_CLOSED', 'true');
    winbackMocks.resolveWinbackResumeToken.mockResolvedValueOnce({
      entryId: '11111111-1111-4111-8111-111111111111',
      batchId: 'batch-a',
      capabilityKey: 'public-profile-pages',
    });

    const result = await StartPage({
      searchParams: Promise.resolve({
        resume: 'winback',
        w: 'valid-token',
      }),
    });

    expect(onboardingBoundaryProps(result)).toMatchObject({
      sessionLabel: 'pending',
    });
    expect(winbackMocks.recordWinbackResumeClick).toHaveBeenCalledOnce();
  });

  it('keeps the closed-signup redirect for an unknown winback token', async () => {
    vi.stubEnv('FEATURE_PUBLIC_SIGNUP_CLOSED', 'true');
    winbackMocks.resolveWinbackResumeToken.mockResolvedValueOnce(null);

    await expect(
      StartPage({
        searchParams: Promise.resolve({
          resume: 'winback',
          w: 'invalid-token',
        }),
      })
    ).rejects.toThrow('redirect:/waitlist');
    expect(winbackMocks.recordWinbackResumeClick).not.toHaveBeenCalled();
  });
});
