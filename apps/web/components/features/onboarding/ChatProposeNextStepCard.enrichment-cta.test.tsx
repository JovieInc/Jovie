import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dispatchOnboardingEnrichmentCta,
  resetOnboardingEnrichmentCtaListenersForTests,
} from '@/lib/onboarding/onboarding-enrichment-cta-bridge';
import {
  ChatProposeNextStepCard,
  type NextStepCardPayload,
} from './ChatProposeNextStepCard';

const { authState } = vi.hoisted(() => ({
  authState: { isSignedIn: false, canRenderClerkUi: true },
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isSignedIn: authState.isSignedIn }),
  useCanRenderClerkUi: () => authState.canRenderClerkUi,
}));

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

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

const payload = (
  kind: NextStepCardPayload['decision']['kind']
): NextStepCardPayload => ({
  action: 'propose_next_step',
  decision: { kind, rationale: 'fixture', score: 0.8 },
});

describe('ChatProposeNextStepCard enrichment CTA (ONB-78/80)', () => {
  beforeEach(() => {
    authState.isSignedIn = false;
    authState.canRenderClerkUi = true;
    resetOnboardingEnrichmentCtaListenersForTests();
  });

  it('opens Instagram expand from chat CTA bridge without inventing attach', async () => {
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

    try {
      render(
        <ChatProposeNextStepCard
          payload={payload('waitlist')}
          claimHandle='daftpunk'
        />
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('onboarding-post-keep-enrichment')
        ).toBeInTheDocument();
      });

      let handled = false;
      await act(async () => {
        handled = dispatchOnboardingEnrichmentCta({
          kind: 'platform',
          platform: 'instagram',
        });
      });
      expect(handled).toBe(true);

      await waitFor(() => {
        expect(
          screen.getByTestId('onboarding-enrichment-social-panel')
        ).toBeInTheDocument();
      });
      expect(
        screen.getByTestId('onboarding-enrichment-social-instagram')
      ).toHaveAttribute('aria-pressed', 'true');
      expect(
        screen.getByTestId('onboarding-enrichment-social-chip')
      ).toHaveTextContent('Instagram / TikTok Noted');
      expect(
        screen.queryByTestId('onboarding-attach-account')
      ).not.toBeInTheDocument();
      expect(store.get('jovie:onboarding:enrichment:v1')).toContain(
        'instagram'
      );
      expect(screen.getByTestId('signup-surface')).toBeInTheDocument();

      await act(async () => {
        expect(dispatchOnboardingEnrichmentCta({ kind: 'open-social' })).toBe(
          true
        );
      });
      expect(
        screen.getByTestId('onboarding-enrichment-social-panel')
      ).toBeInTheDocument();
    } finally {
      resetOnboardingEnrichmentCtaListenersForTests();
      vi.unstubAllGlobals();
    }
  });

  it('opens audience expand and notes a band from chat CTA bridge', async () => {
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

    try {
      render(
        <ChatProposeNextStepCard
          payload={payload('waitlist')}
          claimHandle='daftpunk'
        />
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('onboarding-enrichment-audience-chip')
        ).toBeInTheDocument();
      });

      await act(async () => {
        expect(dispatchOnboardingEnrichmentCta({ kind: 'open-audience' })).toBe(
          true
        );
      });
      await waitFor(() => {
        expect(
          screen.getByTestId('onboarding-enrichment-audience-panel')
        ).toBeInTheDocument();
      });

      await act(async () => {
        expect(
          dispatchOnboardingEnrichmentCta({
            kind: 'audience-band',
            band: '5k_to_50k',
          })
        ).toBe(true);
      });
      await waitFor(() => {
        expect(
          screen.queryByTestId('onboarding-enrichment-audience-panel')
        ).not.toBeInTheDocument();
      });
      expect(
        screen.getByTestId('onboarding-enrichment-audience-chip')
      ).toHaveTextContent('Audience Noted');
      expect(store.get('jovie:onboarding:enrichment:v1')).toContain(
        '5k_to_50k'
      );
      expect(screen.getByTestId('signup-surface')).toBeInTheDocument();
    } finally {
      resetOnboardingEnrichmentCtaListenersForTests();
      vi.unstubAllGlobals();
    }
  });
});
