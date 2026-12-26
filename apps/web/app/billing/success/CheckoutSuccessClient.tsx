'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { UpgradeConfirmation } from '@/components/organisms/billing/UpgradeConfirmation';
import { APP_ROUTES } from '@/constants/routes';
import { page, track } from '@/lib/analytics';
import type {
  UpgradeNextStep,
  UpgradePreview,
} from '@/lib/billing/upgrade-preview';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { useBillingStatusQuery } from '@/lib/queries';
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
  {
    ssr: false,
    loading: () => (
      <div
        className='min-h-96 w-full flex-1 rounded-t-3xl border border-b-0 border-subtle bg-page'
        aria-hidden
      />
    ),
  }
);

export interface CheckoutSuccessClientProps {
  /** The buyer's own page, when they have one. */
  readonly preview?: UpgradePreview | null;
  /** The countdown page when a release is coming, otherwise their page. */
  readonly nextStep?: UpgradeNextStep | null;
}

function getVerificationButtonLabel(state: string): string {
  if (state === 'success') return 'Verification Requested';
  if (state === 'submitting') return 'Sending Request…';
  return 'Request Verified Badge';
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

export function CheckoutSuccessClient({
  preview = null,
  nextStep = null,
}: CheckoutSuccessClientProps) {
  const searchParams = useSearchParams();
  const isOnboardingUpgrade = searchParams.get('source') === 'onboarding';
  const checkoutSessionId = searchParams.get('session_id');
  const [requestState, setRequestState] = useState<
    'idle' | 'submitting' | 'success' | 'error'
  >('idle');
  const { data: billingData } = useBillingStatusQuery();
  const [feedback, setFeedback] = useState<string | null>(null);
  const {
    receipt,
    pending: isSessionPlanPending,
    retry,
  } = useCheckoutConfirmation(checkoutSessionId);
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
      page: 'success',
    });
    page('checkout_success', {
      page_type: 'billing',
      section: 'success',
      conversion: true,
    });
  }, [view]);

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
        source: 'billing_success',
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

  const { needsProfile, proofPending, profileLive, sessionStatus } = receipt;
  const openCheckoutUrl = receipt.checkoutUrl;
  const canOpenPage =
    !proofPending &&
    !needsProfile &&
    (checkoutSessionId ? profileLive !== false : profileLive === true);
  const { title, subtitle } = resolveCheckoutSuccessCopy({
    view,
    needsProfile,
    proofPending,
    proofPendingTerms: PROOF_PENDING_TERMS,
    sessionStatus,
  });

  const actions =
    view.kind === 'success'
      ? resolvePaidSuccessActions({
          plan: view.plan,
          needsProfile,
          proofPending,
          canOpenPage,
          returnChatHref: receipt.returnChatHref,
          nextStep,
        })
      : view.kind === 'recovery' &&
          view.reason !== 'not_entitled' &&
          sessionStatus !== 'open'
        ? {
            primary: { href: APP_ROUTES.DASHBOARD, label: 'Open Jovie' },
            secondary: null,
          }
        : null;

  return (
    <UpgradeConfirmation
      kind={view.kind}
      title={title}
      subtitle={subtitle}
      primary={actions?.primary}
      secondary={actions?.secondary}
      status={
        view.kind === 'success'
          ? view.paymentStatus === 'paid'
            ? 'Payment confirmed.'
            : 'Checkout confirmed. No payment was due.'
          : null
      }
      openCheckoutUrl={openCheckoutUrl}
      onCheckAgain={checkoutSessionId && !isSessionPlanPending ? retry : null}
      verification={
        view.kind === 'success' &&
        billingData?.isPro &&
        isArtistVisibilityPlan(view.plan)
          ? {
              label: getVerificationButtonLabel(requestState),
              disabled:
                requestState === 'submitting' || requestState === 'success',
              onRequest: handleRequestVerification,
            }
          : null
      }
      feedback={feedback}
      preview={preview ? <UpgradeProfilePreview preview={preview} /> : null}
    />
  );
}
