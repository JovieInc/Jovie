'use client';

import { Button } from '@jovie/ui';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ReceiptContext,
  UpgradeConfirmation,
} from '@/components/organisms/billing/UpgradeConfirmation';
import { APP_ROUTES } from '@/constants/routes';
import { page, track } from '@/lib/analytics';
import { formatReceipt } from '@/lib/billing/offer/claims';
import { paidScreen } from '@/lib/billing/offer/paid';
import type {
  UpgradeNextStep,
  UpgradePreview,
} from '@/lib/billing/upgrade-preview';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { useBillingStatusQuery } from '@/lib/queries';
import { derivePlanGate } from '@/lib/queries/usePlanGate';
import {
  isArtistVisibilityPlan,
  resolveCheckoutSuccessCopy,
  resolveCheckoutSuccessView,
  resolvePaidSuccessActions,
  shouldCelebratePaidSuccess,
} from './checkout-success-state';
import { useCheckoutConfirmation } from './use-checkout-confirmation';

// The artist's live page template is heavy; it loads after the confirmation
// paints so this page's first JavaScript stays inside its route budget.
const UpgradeProfilePreview = dynamic(
  () =>
    import('@/components/organisms/billing/UpgradeProfilePreview').then(
      module => module.UpgradeProfilePreview
    ),
  { ssr: false, loading: () => null }
);

export interface CheckoutSuccessClientProps {
  readonly hasEmails?: boolean;
  readonly claimScreen?: React.ReactNode;
  readonly claimStage?: string | null;
  /** The buyer's own page, when they have one. */
  readonly preview?: UpgradePreview | null;
  /** Page address for the secondary chat action. */
  readonly nextStep?: UpgradeNextStep | null;
}

function getVerificationButtonLabel(state: string): string {
  if (state === 'success') return 'Verification Requested';
  if (state === 'submitting') return 'Sending Request…';
  return paidScreen.request;
}

const SUCCESS_REGION_IDS = [
  'checkout-success-pending',
  'checkout-success-recovery',
  'checkout-success-paid',
] as const;

/**
 * Next streams the success page into a hidden segment, then reveals it. If the
 * live page paints first, that hidden segment stays in the document as a second
 * recovery region. A buyer does not see it, and Playwright still counts it.
 * Drop the leftover once the live region is in the document.
 */
function dropHiddenStreamedSuccessCopies(): void {
  for (const testId of SUCCESS_REGION_IDS) {
    const nodes = [
      ...document.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`),
    ];
    const live = nodes.some(node => node.closest('[hidden]') === null);
    if (!live) continue;
    for (const node of nodes) {
      node.closest('[hidden]')?.remove();
    }
  }
}

function usePaidCheckout({
  preview = null,
  hasEmails = false,
  claimScreen,
  claimStage,
}: CheckoutSuccessClientProps) {
  const searchParams = useSearchParams();
  const isOnboardingUpgrade = searchParams.get('source') === 'onboarding';
  const checkoutSessionId = searchParams.get('session_id');

  const {
    receipt,
    pending: isSessionPlanPending,
    retry,
  } = useCheckoutConfirmation(checkoutSessionId);
  // Sign-up ends on the artist's page, never in a stale conversation.
  const returnChatHref = isOnboardingUpgrade ? null : receipt.returnChatHref;
  const conversionTrackedRef = useRef(false);
  const onboardingTrackedRef = useRef(false);
  const celebrationTrackedRef = useRef(false);

  const view = useMemo(
    () =>
      resolveCheckoutSuccessView({
        checkoutSessionId,
        isSessionPlanPending,
        validatedSessionPlan: receipt.plan,
        confirmationStatus: receipt.status,
        paymentStatus: receipt.paymentStatus,
      }),
    [checkoutSessionId, isSessionPlanPending, receipt]
  );

  const artistSuccess =
    view.kind === 'success' &&
    isArtistVisibilityPlan(view.plan) &&
    view.paymentStatus === 'paid' &&
    !returnChatHref &&
    !receipt.needsProfile;
  const inlineClaim = artistSuccess && receipt.proofPending && claimScreen;
  const ready =
    artistSuccess && !receipt.proofPending && receipt.profileLive !== null;
  const variant = !ready
    ? null
    : preview?.artist.isVerified
      ? 'verified'
      : hasEmails
        ? 'withEmails'
        : 'noEmails';
  const version = inlineClaim ? claimStage : (variant ?? view.kind);
  useLayoutEffect(() => {
    dropHiddenStreamedSuccessCopies();
    // The streamed copy can land after the first paint, once the response
    // finishes. Watch until this page leaves so that late copy is removed too.
    const observer = new MutationObserver(() => {
      dropHiddenStreamedSuccessCopies();
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [view.kind]);

  useEffect(() => {
    if (!shouldCelebratePaidSuccess(view) || conversionTrackedRef.current) {
      return;
    }
    conversionTrackedRef.current = true;
    track('subscription_success', {
      flow_type: 'checkout',
      version,
      page: 'success',
    });
    page('checkout_success', {
      page_type: 'billing',
      section: 'success',
      conversion: true,
      version,
    });
  }, [view, version]);

  useEffect(() => {
    if (!shouldCelebratePaidSuccess(view)) return;
    if (checkoutSessionId && isSessionPlanPending) return;
    if (!celebrationTrackedRef.current) {
      celebrationTrackedRef.current = true;
      track('checkout_celebration_shown', { planType: view.plan });
    }
    if (isOnboardingUpgrade && !onboardingTrackedRef.current) {
      onboardingTrackedRef.current = true;
      track('onboarding_upgrade_success', { plan: view.plan });
    }
  }, [checkoutSessionId, isOnboardingUpgrade, isSessionPlanPending, view]);

  const checkAgain = checkoutSessionId && !isSessionPlanPending ? retry : null;
  return {
    receipt,
    view,
    variant,
    inlineClaim,
    session: checkoutSessionId,
    checkAgain,
    returnChatHref,
  } as const;
}

export function RequestBadge({
  source = 'claim_status',
}: Readonly<{ source?: string }>) {
  const [requestState, setRequestState] = useState<
    'idle' | 'submitting' | 'success' | 'error'
  >('idle');
  const [feedback, setFeedback] = useState<string | null>(null);
  const handleRequestVerification = async () => {
    if (requestState === 'submitting') return;

    setRequestState('submitting');
    setFeedback(null);

    try {
      const response = await fetch('/api/verification/request', {
        method: 'POST',
      });

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          body?.error ??
            'We could not send your request. Please try again in a moment.'
        );
      }

      track('verification_request_submitted', {
        source,
      });
      setRequestState('success');
      setFeedback('Request sent. Our team has been notified.');
    } catch (error) {
      setRequestState('error');
      setFeedback(
        error instanceof Error
          ? error.message
          : 'We could not send your request. Please try again in a moment.'
      );
    }
  };

  return (
    <>
      <Button
        type='button'
        variant='ghost'
        size='sm'
        onClick={handleRequestVerification}
        disabled={requestState === 'submitting' || requestState === 'success'}
      >
        {getVerificationButtonLabel(requestState)}
      </Button>
      {feedback && (
        <output className='w-full text-xs text-secondary-token'>
          {feedback}
        </output>
      )}
    </>
  );
}

export function CheckoutSuccessClient(props: CheckoutSuccessClientProps) {
  const { preview = null, nextStep = null, claimScreen } = props;
  const { canBeVerified } = derivePlanGate(useBillingStatusQuery().data);
  const checkout = usePaidCheckout(props);
  const { receipt, view, variant, returnChatHref } = checkout;
  const { needsProfile, proofPending, profileLive, sessionStatus } = receipt;
  const openCheckoutUrl = receipt.checkoutUrl;
  const canOpenPage =
    !proofPending &&
    !needsProfile &&
    (checkout.session ? profileLive !== false : profileLive === true);
  const { title, subtitle } = resolveCheckoutSuccessCopy({
    view,
    needsProfile,
    proofPending,
    proofPendingTerms: PROOF_PENDING_TERMS,
    sessionStatus,
  });

  const openJovie = { href: APP_ROUTES.DASHBOARD, label: paidScreen.open };
  const actions =
    view.kind === 'success'
      ? resolvePaidSuccessActions({
          plan: view.plan,
          needsProfile,
          proofPending,
          canOpenPage,
          returnChatHref,
          nextStep,
        })
      : view.kind === 'recovery' && sessionStatus !== 'open'
        ? view.reason !== 'activating'
          ? { primary: null, secondary: openJovie }
          : { primary: openJovie, secondary: null }
        : null;

  const status = formatReceipt(receipt);
  if (checkout.inlineClaim)
    return (
      <ReceiptContext.Provider value={status}>
        <div data-testid='checkout-success-paid'>{claimScreen}</div>
      </ReceiptContext.Provider>
    );
  return (
    <UpgradeConfirmation
      kind={view.kind}
      title={variant ? paidScreen.title : title}
      subtitle={variant ? paidScreen[variant] : subtitle}
      primary={
        variant === 'withEmails'
          ? {
              href: APP_ROUTES.CONTACTS_AUDIENCE_LIST,
              label: paidScreen.download,
            }
          : actions?.primary
      }
      secondary={actions?.secondary}
      badge={
        view.kind === 'success' &&
        canBeVerified &&
        isArtistVisibilityPlan(view.plan) &&
        !proofPending &&
        !needsProfile &&
        !preview?.artist.isVerified ? (
          <RequestBadge source='billing_success' />
        ) : null
      }
      status={view.kind === 'success' ? status : null}
      openCheckoutUrl={openCheckoutUrl}
      onCheckAgain={checkout.checkAgain}
      preview={preview ? <UpgradeProfilePreview preview={preview} /> : null}
    />
  );
}
