import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import {
  resolveCheckoutSuccessCopy,
  resolveCheckoutSuccessView,
  resolvePaidSuccessActions,
  shouldCelebratePaidSuccess,
} from './checkout-success-state';

const COUNTDOWN = {
  kind: 'countdown',
  label: 'Open Countdown Page',
  href: '/artist/next-single',
  pageHref: '/artist',
} as const;

describe('resolveCheckoutSuccessView', () => {
  it('requires a confirmed session and payment before paid success', () => {
    const pending = resolveCheckoutSuccessView({
      checkoutSessionId: 'cs_test',
      isSessionPlanPending: true,
      validatedSessionPlan: null,
      confirmationStatus: 'pending',
      paymentStatus: null,
    });
    const sessionOnly = resolveCheckoutSuccessView({
      checkoutSessionId: 'cs_test',
      isSessionPlanPending: false,
      validatedSessionPlan: 'pro',
      confirmationStatus: 'unconfirmed',
      paymentStatus: null,
    });
    const directNav = resolveCheckoutSuccessView({
      checkoutSessionId: null,
      isSessionPlanPending: false,
      validatedSessionPlan: 'pro',
      confirmationStatus: 'confirmed',
      paymentStatus: 'paid',
    });
    const failed = resolveCheckoutSuccessView({
      checkoutSessionId: 'cs_test',
      isSessionPlanPending: false,
      validatedSessionPlan: null,
      confirmationStatus: 'unconfirmed',
      paymentStatus: null,
    });
    const statusOnly = resolveCheckoutSuccessView({
      checkoutSessionId: 'cs_test',
      isSessionPlanPending: false,
      validatedSessionPlan: null,
      confirmationStatus: 'confirmed',
      paymentStatus: null,
    });
    expect(pending).toEqual({ kind: 'pending', reason: 'session' });
    expect(sessionOnly).toEqual({
      kind: 'recovery',
      reason: 'session_unconfirmed',
    });
    expect(directNav).toEqual({ kind: 'recovery', reason: 'not_entitled' });
    expect(failed).toEqual({ kind: 'recovery', reason: 'session_unconfirmed' });
    expect(statusOnly.kind).not.toBe('success');
    expect(shouldCelebratePaidSuccess(failed)).toBe(false);
    expect(shouldCelebratePaidSuccess(directNav)).toBe(false);
    expect(
      resolveCheckoutSuccessView({
        checkoutSessionId: 'cs_test',
        isSessionPlanPending: false,
        validatedSessionPlan: 'pro',
        confirmationStatus: 'confirmed',
        paymentStatus: 'paid',
      })
    ).toMatchObject({ kind: 'success', plan: 'pro', paymentStatus: 'paid' });
  });
});

describe('resolvePaidSuccessActions', () => {
  const base = {
    plan: 'pro' as const,
    needsProfile: false,
    canOpenPage: true,
    returnChatHref: null,
    nextStep: COUNTDOWN,
  };

  it('offers a way to confirm the claim while proof is pending', () => {
    expect(
      resolvePaidSuccessActions({
        ...base,
        canOpenPage: false,
        proofPending: true,
      })
    ).toEqual({
      primary: { label: 'Open Jovie', href: '/app' },
      secondary: { label: "Confirm It's You", href: CLAIM_STATUS_HREF },
    });
  });

  it('leads with the countdown page when a release is coming', () => {
    expect(resolvePaidSuccessActions(base)).toEqual({
      primary: { label: 'Open Countdown Page', href: '/artist/next-single' },
      secondary: { label: 'Open Page', href: '/artist' },
    });
  });

  it('opens the page, then the app, when nothing is coming', () => {
    expect(
      resolvePaidSuccessActions({
        ...base,
        nextStep: {
          kind: 'page',
          label: 'Open Page',
          href: '/artist',
          pageHref: '/artist',
        },
      })
    ).toEqual({
      primary: { label: 'Open Page', href: '/artist' },
      secondary: { label: 'Open Jovie', href: APP_ROUTES.DASHBOARD },
    });
  });

  it('routes a paid buyer without a claimed profile to claim a link', () => {
    expect(resolvePaidSuccessActions({ ...base, needsProfile: true })).toEqual({
      primary: { label: 'Claim Your Link', href: APP_ROUTES.START },
      secondary: null,
    });
  });

  it('never opens a page that is not live yet', () => {
    expect(resolvePaidSuccessActions({ ...base, canOpenPage: false })).toEqual({
      primary: { label: 'Open Jovie', href: APP_ROUTES.DASHBOARD },
      secondary: null,
    });
  });

  it('returns a chat upgrade to its conversation', () => {
    expect(
      resolvePaidSuccessActions({ ...base, returnChatHref: '/app/chat/t1' })
        .primary
    ).toEqual({ label: 'Return To Your Conversation', href: '/app/chat/t1' });
  });
});

describe('resolveCheckoutSuccessCopy', () => {
  const paid = {
    kind: 'success',
    plan: 'pro',
    displayName: 'Jovie Pro',
    paymentStatus: 'paid',
  } as const;

  it('names the plan and what it turned on', () => {
    expect(
      resolveCheckoutSuccessCopy({
        view: paid,
        needsProfile: false,
        proofPending: false,
        proofPendingTerms: PROOF_PENDING_TERMS,
        sessionStatus: null,
      })
    ).toEqual({
      title: "You're on Jovie Pro",
      subtitle: 'You have more messages and a longer history for your numbers.',
    });
  });

  it('keeps the proof terms while the page waits to go live', () => {
    expect(
      resolveCheckoutSuccessCopy({
        view: paid,
        needsProfile: false,
        proofPending: true,
        proofPendingTerms: PROOF_PENDING_TERMS,
        sessionStatus: null,
      }).subtitle
    ).toBe(PROOF_PENDING_TERMS);
  });

  it.each(['expired', null])(
    'does not imply payment when status is %s',
    sessionStatus => {
      expect(
        resolveCheckoutSuccessCopy({
          view: { kind: 'recovery', reason: 'session_unconfirmed' },
          needsProfile: false,
          proofPending: false,
          proofPendingTerms: PROOF_PENDING_TERMS,
          sessionStatus,
        })
      ).toEqual({
        title: "We couldn't check your payment yet",
        subtitle: 'Check again before you pay a second time',
      });
    }
  );

  it('says a payment did not go through while the checkout is still open', () => {
    expect(
      resolveCheckoutSuccessCopy({
        view: { kind: 'recovery', reason: 'session_unconfirmed' },
        needsProfile: false,
        proofPending: false,
        proofPendingTerms: PROOF_PENDING_TERMS,
        sessionStatus: 'open',
      }).title
    ).toBe("Payment didn't go through");
  });
});
