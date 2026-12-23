import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingClaimHandoffProvider } from '@/hooks/useOnboardingClaimHandoff';
import { ONBOARDING_FUNNEL_EVENTS } from '@/lib/onboarding/funnel-events';
import { resetOnboardingEnrichmentCtaListenersForTests } from '@/lib/onboarding/onboarding-enrichment-cta-bridge';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  ChatProposeNextStepCard,
  type NextStepCardPayload,
} from './ChatProposeNextStepCard';

const { authState, trackMock } = vi.hoisted(() => ({
  authState: { isSignedIn: false, canRenderClerkUi: true },
  trackMock: vi.fn(),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isSignedIn: authState.isSignedIn }),
  useCanRenderClerkUi: () => authState.canRenderClerkUi,
}));

// AuthShell is certified on its own; a labelled form stands in for it here.
vi.mock('@/features/auth', () => ({
  AuthShell: ({
    claimHandle,
    accessKind = 'claim',
  }: {
    claimHandle?: string;
    accessKind?: 'claim' | 'waitlist';
  }) => (
    <form aria-label='Create your account' data-testid='signup-surface'>
      {claimHandle ? (
        <h2>
          {accessKind === 'waitlist' ? 'Reserve' : 'Claim'} @{claimHandle}
        </h2>
      ) : null}
    </form>
  ),
}));

vi.mock('@/lib/analytics', () => ({ track: trackMock }));

const payload = (
  kind: NextStepCardPayload['decision']['kind']
): NextStepCardPayload => ({
  action: 'propose_next_step',
  decision: { kind, rationale: 'fixture', score: 0.8 },
});

// State and accessibility coverage for each render path. Waitlist
// truthfulness lives in tests/components/features/onboarding.
describe('ChatProposeNextStepCard states', () => {
  beforeEach(() => {
    authState.isSignedIn = false;
    authState.canRenderClerkUi = true;
    trackMock.mockClear();
    resetOnboardingEnrichmentCtaListenersForTests();
  });

  it('renders nothing while the model gathers more information', async () => {
    const { container } = render(
      <ChatProposeNextStepCard payload={payload('needs_more_info')} />
    );

    expect(container).toBeEmptyDOMElement();
    expect(trackMock).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it('asks a signed-in instant-access visitor for the missing link with its box (JOV-17919)', async () => {
    authState.isSignedIn = true;
    const { container } = render(
      <OnboardingClaimHandoffProvider status='intake-required'>
        <ChatProposeNextStepCard payload={payload('instant_access')} />
      </OnboardingClaimHandoffProvider>
    );

    expect(
      screen.getByText(/add the link to your instagram or tiktok profile/i)
    ).toBeVisible();
    expect(screen.getByLabelText('Profile Link')).toBeVisible();
    expect(screen.queryByTestId('signup-surface')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('opens the existing waitlist receipt from a saved draft', async () => {
    authState.isSignedIn = true;
    const { container } = render(
      <OnboardingClaimHandoffProvider status='waitlist-saved'>
        <ChatProposeNextStepCard payload={payload('waitlist')} />
      </OnboardingClaimHandoffProvider>
    );

    expect(screen.getByText(/your profile is saved as a draft/i)).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'View Waitlist Receipt' })
    ).toHaveAttribute('href', '/waitlist');
    expect(trackMock).not.toHaveBeenCalledWith(
      ONBOARDING_FUNNEL_EVENTS.WAITLIST_SAVE_STARTED,
      expect.anything()
    );
    await expectNoA11yViolations(container);
  });

  it('offers inline sign-up on instant access and counts the qualification', async () => {
    const { container } = render(
      <ChatProposeNextStepCard
        payload={payload('instant_access')}
        claimHandle='timwhite'
      />
    );

    expect(
      screen.getByText(/add an email to save your profile/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Claim @timwhite' })
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('onboarding-post-keep-enrichment')
    ).toBeInTheDocument();
    expect(screen.getByTestId('signup-surface')).toBeInTheDocument();
    expect(trackMock).toHaveBeenCalledWith(
      ONBOARDING_FUNNEL_EVENTS.QUALIFIED,
      expect.objectContaining({ surface: 'start_chat' })
    );
    await expectNoA11yViolations(container);
  });

  it('keeps enrichment chips subordinate and carries notes under auth', async () => {
    const user = userEvent.setup();
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });

    render(
      <ChatProposeNextStepCard
        payload={payload('instant_access')}
        claimHandle='timwhite'
      />
    );

    expect(screen.getByTestId('signup-surface')).toBeInTheDocument();
    expect(
      screen.getByText(/optional — does not change signup/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('onboarding-attach-account')
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId('onboarding-enrichment-social-chip'));
    await user.click(
      screen.getByTestId('onboarding-enrichment-social-instagram')
    );
    // ONB-32: panel stays open for optional URL; platform-only already noted.
    expect(
      screen.getByTestId('onboarding-enrichment-social-panel')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('onboarding-enrichment-social-url')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('onboarding-enrichment-social-chip')
    ).toHaveTextContent('Instagram / TikTok Noted');
    expect(store.get('jovie:onboarding:enrichment:v1')).toContain('instagram');

    await user.click(
      screen.getByTestId('onboarding-enrichment-social-url-save')
    );
    expect(
      screen.queryByTestId('onboarding-enrichment-social-panel')
    ).not.toBeInTheDocument();
    expect(store.get('jovie:onboarding:enrichment:v1')).toContain('instagram');
    expect(store.get('jovie:onboarding:enrichment:v1')).not.toContain(
      'socialUrl'
    );

    // Tap path (ONB-21); free-text CTA: ChatProposeNextStepCard.enrichment-cta.test.tsx (ONB-80).
    await user.click(screen.getByTestId('onboarding-enrichment-audience-chip'));
    await user.click(
      screen.getByTestId('onboarding-enrichment-audience-5k_to_50k')
    );
    expect(
      screen.getByTestId('onboarding-enrichment-audience-chip')
    ).toHaveTextContent('Audience Noted');
    expect(store.get('jovie:onboarding:enrichment:v1')).toContain('5k_to_50k');

    // Primary auth surface remains after optional notes.
    expect(screen.getByTestId('signup-surface')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('collects an optional enrichment profile URL after platform select (ONB-32)', async () => {
    const user = userEvent.setup();
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });

    render(
      <ChatProposeNextStepCard
        payload={payload('waitlist')}
        claimHandle='wattwhite'
      />
    );

    await user.click(screen.getByTestId('onboarding-enrichment-social-chip'));
    await user.click(
      screen.getByTestId('onboarding-enrichment-social-instagram')
    );

    const urlInput = screen.getByTestId('onboarding-enrichment-social-url');
    await user.type(urlInput, 'https://www.instagram.com/wattwhite');
    // Retention: typed value survives while panel stays open.
    expect(urlInput).toHaveValue('https://www.instagram.com/wattwhite');

    await user.click(
      screen.getByTestId('onboarding-enrichment-social-url-save')
    );
    expect(
      screen.queryByTestId('onboarding-enrichment-social-panel')
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId('onboarding-enrichment-social-chip')
    ).toHaveTextContent('Instagram / TikTok Link Noted');
    const notes = JSON.parse(
      store.get('jovie:onboarding:enrichment:v1') ?? '{}'
    ) as { platform?: string; socialUrl?: string };
    expect(notes.platform).toBe('instagram');
    expect(notes.socialUrl).toBe('https://www.instagram.com/wattwhite');
    expect(screen.getByTestId('signup-surface')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('rehydrates enrichment chip labels from sessionStorage on remount (ONB-34)', async () => {
    const user = userEvent.setup();
    const store = new Map<string, string>();
    store.set(
      'jovie:onboarding:enrichment:v1',
      JSON.stringify({
        platform: 'instagram',
        audienceBand: '5k_to_50k',
        socialUrl: 'https://www.instagram.com/wattwhite',
        notedAt: new Date().toISOString(),
      })
    );
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });

    const { unmount } = render(
      <ChatProposeNextStepCard
        payload={payload('waitlist')}
        claimHandle='wattwhite'
      />
    );

    expect(
      screen.getByTestId('onboarding-enrichment-social-chip')
    ).toHaveTextContent('Instagram / TikTok Link Noted');
    expect(
      screen.getByTestId('onboarding-enrichment-social-chip')
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByTestId('onboarding-enrichment-audience-chip')
    ).toHaveTextContent('Audience Noted');
    expect(
      screen.getByTestId('onboarding-enrichment-audience-chip')
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('signup-surface')).toBeInTheDocument();

    unmount();
    render(
      <ChatProposeNextStepCard
        payload={payload('waitlist')}
        claimHandle='wattwhite'
      />
    );

    expect(
      screen.getByTestId('onboarding-enrichment-social-chip')
    ).toHaveTextContent('Instagram / TikTok Link Noted');
    expect(
      screen.getByTestId('onboarding-enrichment-audience-chip')
    ).toHaveTextContent('Audience Noted');

    await user.click(screen.getByTestId('onboarding-enrichment-social-chip'));
    expect(
      screen.getByTestId('onboarding-enrichment-social-instagram')
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('onboarding-enrichment-social-url')).toHaveValue(
      'https://www.instagram.com/wattwhite'
    );
    expect(screen.getByTestId('signup-surface')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('rejects a disallowed enrichment URL without writing socialUrl (ONB-32)', async () => {
    const user = userEvent.setup();
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });

    render(
      <ChatProposeNextStepCard
        payload={payload('waitlist')}
        claimHandle='wattwhite'
      />
    );

    await user.click(screen.getByTestId('onboarding-enrichment-social-chip'));
    await user.click(screen.getByTestId('onboarding-enrichment-social-tiktok'));
    await user.type(
      screen.getByTestId('onboarding-enrichment-social-url'),
      'https://evil.example/x'
    );
    await user.click(
      screen.getByTestId('onboarding-enrichment-social-url-save')
    );

    expect(
      screen.getByText(/use an instagram or tiktok profile link/i)
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('onboarding-enrichment-social-panel')
    ).toBeInTheDocument();
    const notes = JSON.parse(
      store.get('jovie:onboarding:enrichment:v1') ?? '{}'
    ) as { platform?: string; socialUrl?: string | null };
    expect(notes.platform).toBe('tiktok');
    expect(notes.socialUrl == null).toBe(true);
    expect(screen.getByTestId('signup-surface')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('keeps the instant-access copy when the auth surface cannot render', async () => {
    authState.canRenderClerkUi = false;
    const { container } = render(
      <ChatProposeNextStepCard payload={payload('instant_access')} />
    );

    expect(
      screen.getByText(/create your account to keep this conversation/i)
    ).toBeInTheDocument();
    expect(screen.queryByTestId('signup-surface')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it.each([
    // ONB-46: without a claim-handoff provider, status stays idle → preparing
    // copy (not forever-receipt).
    [true, true, /preparing to save your request/i],
    [false, false, /save your spot/i],
    [false, true, /save your spot/i],
  ])(
    'renders the waitlist path (signed in %s, auth ui %s) without violations',
    async (signedIn, canRender, copy) => {
      authState.isSignedIn = signedIn;
      authState.canRenderClerkUi = canRender;
      const { container } = render(
        <ChatProposeNextStepCard
          payload={payload('waitlist')}
          claimHandle='wattwhite'
        />
      );

      expect(screen.getByText(copy)).toBeInTheDocument();
      expect(Boolean(screen.queryByTestId('signup-surface'))).toBe(
        !signedIn && canRender
      );
      if (!signedIn && canRender) {
        expect(
          screen.getByRole('heading', { name: 'Reserve @wattwhite' })
        ).toBeInTheDocument();
        expect(
          screen.queryByRole('heading', { name: 'Claim @wattwhite' })
        ).not.toBeInTheDocument();
      }
      await expectNoA11yViolations(container);
    }
  );

  it('carries a long settled handle into the sign-up heading', async () => {
    const handle = 'theextraordinarilylongartistnamethatkeepsgoing';
    const { container } = render(
      <ChatProposeNextStepCard
        payload={payload('instant_access')}
        claimHandle={handle}
      />
    );

    expect(
      screen.getByRole('heading', { name: `Claim @${handle}` })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders the waitlist sign-up inside a right-to-left page', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ChatProposeNextStepCard payload={payload('waitlist')} />
      </div>
    );

    expect(screen.getByTestId('signup-surface')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('anchors waitlist and instant-access AuthShell cards for top-fade clearance (ONB-27)', () => {
    const handle = 'claimpathartist';
    const waitlist = render(
      <ChatProposeNextStepCard
        payload={payload('waitlist')}
        claimHandle='reservepath'
      />
    );
    const waitlistAnchor = waitlist.container.querySelector(
      '[data-onboarding-auth-anchor]'
    );
    expect(waitlistAnchor?.hasAttribute('data-onboarding-auth-anchor')).toBe(
      true
    );
    expect(waitlistAnchor).toContainElement(
      waitlist.getByRole('heading', { name: 'Reserve @reservepath' })
    );
    waitlist.unmount();

    const claim = render(
      <ChatProposeNextStepCard
        payload={payload('instant_access')}
        claimHandle={handle}
      />
    );
    const claimAnchor = claim.container.querySelector(
      '[data-onboarding-auth-anchor]'
    );
    expect(claimAnchor?.hasAttribute('data-onboarding-auth-anchor')).toBe(true);
    expect(claimAnchor).toContainElement(
      claim.getByRole('heading', { name: `Claim @${handle}` })
    );
  });

  it('places enrichment chips above AuthShell in the Keep pin viewport (ONB-30)', () => {
    const { container } = render(
      <ChatProposeNextStepCard
        payload={payload('waitlist')}
        claimHandle='reservepath'
      />
    );
    const enrichment = screen.getByTestId('onboarding-post-keep-enrichment');
    const signup = screen.getByTestId('signup-surface');
    const anchor = container.querySelector('[data-onboarding-auth-anchor]');
    expect(anchor).toContainElement(enrichment);
    expect(anchor).toContainElement(signup);
    // DOM order: chips before signup so the default pin viewport shows them.
    expect(
      Boolean(
        enrichment.compareDocumentPosition(signup) &
          Node.DOCUMENT_POSITION_FOLLOWING
      )
    ).toBe(true);
  });

  it('keeps densified Keep→auth stack with one-step rhythm (ONB-70 + design pass)', () => {
    const { container } = render(
      <ChatProposeNextStepCard
        payload={payload('waitlist')}
        claimHandle='reservepath'
      />
    );
    const anchor = container.querySelector('[data-onboarding-auth-anchor]');
    const enrichment = screen.getByTestId('onboarding-post-keep-enrichment');
    const intro = anchor?.querySelector('p');
    expect(anchor).toHaveClass('space-y-3');
    expect(intro).toHaveClass('text-secondary-token');
    expect(intro).toHaveClass('text-sm');
    expect(enrichment.className).toMatch(/pt-3/);
    expect(enrichment.className).toMatch(/pb-1/);
    expect(enrichment.className).not.toMatch(/\bmt-4\b/);
  });
});
