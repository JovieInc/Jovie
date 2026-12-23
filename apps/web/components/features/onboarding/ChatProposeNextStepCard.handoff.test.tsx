import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingClaimHandoffProvider } from '@/hooks/useOnboardingClaimHandoff';
import {
  POST_KEEP_ENRICHMENT_STORAGE_KEY,
  readPostKeepEnrichmentNotes,
} from '@/lib/onboarding/post-keep-enrichment-notes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  ChatProposeNextStepCard,
  type NextStepCardPayload,
} from './ChatProposeNextStepCard';
import type { ClaimStatus } from './useOnboardingClaim';

const { authState } = vi.hoisted(() => ({
  authState: { isSignedIn: false, canRenderClerkUi: true },
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isSignedIn: authState.isSignedIn }),
  useCanRenderClerkUi: () => authState.canRenderClerkUi,
}));

vi.mock('@/features/auth', () => ({
  AuthShell: () => (
    <form aria-label='Create your account' data-testid='signup-surface' />
  ),
}));

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

const payload = (
  kind: NextStepCardPayload['decision']['kind']
): NextStepCardPayload => ({
  action: 'propose_next_step',
  decision: { kind, rationale: 'fixture', score: 0.8 },
});

describe('ChatProposeNextStepCard claim handoff (ONB-36/38/40/44/46)', () => {
  beforeEach(() => {
    authState.isSignedIn = true;
    authState.canRenderClerkUi = true;
  });

  it('links the conversation for a visitor who is already signed in', async () => {
    const { container } = render(
      <OnboardingClaimHandoffProvider status='pending'>
        <ChatProposeNextStepCard payload={payload('instant_access')} />
      </OnboardingClaimHandoffProvider>
    );

    expect(screen.getByText(/already signed in/i)).toBeInTheDocument();
    expect(screen.queryByTestId('signup-surface')).toBeNull();
    expect(screen.getByTestId('onboarding-claim-handoff-copy')).toHaveAttribute(
      'data-claim-status',
      'pending'
    );
    await expectNoA11yViolations(container);
  });

  it.each([
    ['idle' as ClaimStatus, /preparing to save your request/i, false],
    ['pending' as ClaimStatus, /saving your request/i, false],
    ['no-op' as ClaimStatus, /reply below so we can finish/i, false],
    [
      'intake-required' as ClaimStatus,
      /add the link to your instagram or tiktok profile/i,
      false,
    ],
    ['error' as ClaimStatus, /couldn't save your request/i, true],
    ['identity-conflict' as ClaimStatus, /belongs to another account/i, true],
  ])(
    'reflects waitlist claim handoff status %s',
    async (status, copy, isAlert) => {
      const { container } = render(
        <OnboardingClaimHandoffProvider status={status}>
          <ChatProposeNextStepCard
            payload={payload('waitlist')}
            claimHandle='wattwhite'
          />
        </OnboardingClaimHandoffProvider>
      );

      const handoff = screen.getByTestId('onboarding-claim-handoff-copy');
      expect(handoff).toHaveTextContent(copy);
      expect(handoff).toHaveAttribute('data-claim-status', status);
      expect(handoff.getAttribute('role')).toBe(isAlert ? 'alert' : null);
      if (status === 'pending') {
        expect(
          screen.getByText(/until the receipt appears/i)
        ).toBeInTheDocument();
      } else {
        expect(
          screen.queryByText(/until the receipt appears/i)
        ).not.toBeInTheDocument();
      }
      expect(screen.queryByTestId('signup-surface')).toBeNull();
      await expectNoA11yViolations(container);
    }
  );

  it('does not promise linking while instant-access claim is still idle (ONB-46)', async () => {
    const { container } = render(
      <OnboardingClaimHandoffProvider status='idle'>
        <ChatProposeNextStepCard payload={payload('instant_access')} />
      </OnboardingClaimHandoffProvider>
    );

    expect(
      screen.queryByText(/linking this conversation to your account/i)
    ).toBeNull();
    expect(
      screen.queryByText(/until the receipt appears/i)
    ).not.toBeInTheDocument();
    const handoff = screen.getByTestId('onboarding-claim-handoff-copy');
    expect(handoff).toHaveTextContent(/preparing to link this conversation/i);
    expect(handoff).toHaveAttribute('data-claim-status', 'idle');
    expect(handoff.getAttribute('role')).toBeNull();
    expect(screen.queryByTestId('signup-surface')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('stops promising linking when instant-access claim fails', async () => {
    const { container } = render(
      <OnboardingClaimHandoffProvider status='error'>
        <ChatProposeNextStepCard payload={payload('instant_access')} />
      </OnboardingClaimHandoffProvider>
    );

    expect(screen.queryByText(/linking this conversation/i)).toBeNull();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/couldn't save your request/i);
    await expectNoA11yViolations(container);
  });

  it('names next action when instant-access claim stalls (ONB-38)', async () => {
    const { container } = render(
      <OnboardingClaimHandoffProvider status='no-op'>
        <ChatProposeNextStepCard payload={payload('instant_access')} />
      </OnboardingClaimHandoffProvider>
    );

    expect(screen.queryByText(/linking this conversation/i)).toBeNull();
    const handoff = screen.getByTestId('onboarding-claim-handoff-copy');
    expect(handoff).toHaveTextContent(/reply below so we can finish/i);
    expect(handoff).toHaveAttribute('data-claim-status', 'no-op');
    expect(handoff.getAttribute('role')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('names artist/Spotify next action when intake is required (ONB-40)', async () => {
    const { container } = render(
      <OnboardingClaimHandoffProvider status='intake-required'>
        <ChatProposeNextStepCard payload={payload('instant_access')} />
      </OnboardingClaimHandoffProvider>
    );

    expect(screen.queryByText(/linking this conversation/i)).toBeNull();
    expect(screen.queryByText(/reply below so we can finish/i)).toBeNull();
    const handoff = screen.getByTestId('onboarding-claim-handoff-copy');
    expect(handoff).toHaveTextContent(
      /add the link to your instagram or tiktok profile/i
    );
    expect(
      screen.getByTestId('onboarding-intake-link-form')
    ).toBeInTheDocument();
    expect(handoff).toHaveAttribute('data-claim-status', 'intake-required');
    expect(handoff.getAttribute('role')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('gives a signed-in no-Spotify request a link box that retries the save (JOV-17919)', async () => {
    globalThis.sessionStorage.removeItem(POST_KEEP_ENRICHMENT_STORAGE_KEY);
    const onRetryClaim = vi.fn();
    const { container } = render(
      <OnboardingClaimHandoffProvider
        status='intake-required'
        onRetryClaim={onRetryClaim}
      >
        <ChatProposeNextStepCard
          payload={payload('waitlist')}
          claimHandle='dogfoodtestartist'
        />
      </OnboardingClaimHandoffProvider>
    );

    expect(screen.queryByText(/sign up/i)).toBeNull();
    const input = screen.getByTestId('onboarding-intake-social-url');
    const save = screen.getByTestId('onboarding-intake-social-url-save');

    fireEvent.change(input, { target: { value: 'https://example.com/me' } });
    fireEvent.click(save);
    expect(onRetryClaim).not.toHaveBeenCalled();
    expect(
      screen.getByText('Use an Instagram or TikTok profile link.')
    ).toBeInTheDocument();

    fireEvent.change(input, {
      target: { value: 'https://www.tiktok.com/@dogfood' },
    });
    fireEvent.click(save);
    expect(onRetryClaim).toHaveBeenCalledTimes(1);
    expect(readPostKeepEnrichmentNotes()).toMatchObject({
      platform: 'tiktok',
      socialUrl: 'https://www.tiktok.com/@dogfood',
    });
    await expectNoA11yViolations(container);
  });

  it('names opening waitlist receipt when claim settles to claimed (ONB-44)', async () => {
    const { container } = render(
      <OnboardingClaimHandoffProvider status='claimed'>
        <ChatProposeNextStepCard
          payload={payload('waitlist')}
          claimHandle='wattwhite'
        />
      </OnboardingClaimHandoffProvider>
    );

    const handoff = screen.getByTestId('onboarding-claim-handoff-copy');
    expect(handoff).toHaveTextContent(/opening your waitlist receipt/i);
    expect(handoff).toHaveAttribute('data-claim-status', 'claimed');
    expect(handoff.getAttribute('role')).toBeNull();
    expect(
      screen.queryByText(/until the receipt appears/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('signup-surface')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('names opening checkout when instant-access claim settles to claimed (ONB-44)', async () => {
    const { container } = render(
      <OnboardingClaimHandoffProvider status='claimed'>
        <ChatProposeNextStepCard payload={payload('instant_access')} />
      </OnboardingClaimHandoffProvider>
    );

    expect(screen.queryByText(/linking this conversation/i)).toBeNull();
    expect(
      screen.queryByText(/until the receipt appears/i)
    ).not.toBeInTheDocument();
    const handoff = screen.getByTestId('onboarding-claim-handoff-copy');
    expect(handoff).toHaveTextContent(/opening checkout/i);
    expect(handoff).toHaveAttribute('data-claim-status', 'claimed');
    expect(handoff.getAttribute('role')).toBeNull();
    await expectNoA11yViolations(container);
  });
});
