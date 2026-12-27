'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import { ReceiptContext } from '@/app/claim/status/PaidReceipt';
import { RequestBadge } from '@/app/claim/status/RequestBadge';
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
  { ssr: false, loading: () => null }
);

export interface CheckoutSuccessClientProps {
  readonly claimScreen?: ReactNode;
  readonly claimStage?: string | null;
  /** The buyer's own page, when they have one. */
  readonly preview?: UpgradePreview | null;
  /** The countdown page when a release is coming, otherwise their page. */
  readonly nextStep?: UpgradeNextStep | null;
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
  claimScreen,
  claimStage,
  nextStep = null,
}: CheckoutSuccessClientProps) {
  const searchParams = useSearchParams();
  const isOnboardingUpgrade = searchParams.get('source') === 'onboarding';
  const checkoutSessionId = searchParams.get('session_id');
  const { data: billingData } = useBillingStatusQuery();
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

  const artistSuccess =
    view.kind === 'success' &&
    isArtistVisibilityPlan(view.plan) &&
    view.paymentStatus === 'paid' &&
    !receipt.returnChatHref &&
    !receipt.needsProfile;
  const inlineClaim =
    artistSuccess &&
    receipt.paymentStatus === 'paid' &&
    receipt.proofPending &&
    claimScreen;
  const ready =
    artistSuccess && !receipt.proofPending && receipt.profileLive !== null;
  const countdown =
    ready && receipt.profileLive && nextStep?.kind === 'countdown'
      ? preview?.releases.find(
          release => nextStep.href === nextStep.pageHref + '/' + release.slug
        )
      : null;
  const version = inlineClaim
    ? claimStage
    : ready
      ? countdown
        ? 'countdown'
        : 'add_release'
      : view.kind;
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

  const openJovie = { href: APP_ROUTES.DASHBOARD, label: 'Open Jovie' };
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
      : view.kind === 'recovery' && sessionStatus !== 'open'
        ? view.reason !== 'activating'
          ? { primary: null, secondary: openJovie }
          : { primary: openJovie, secondary: null }
        : null;

  const status = formatReceipt(receipt);
  if (inlineClaim)
    return (
      <ReceiptContext.Provider value={status}>
        <div data-testid='checkout-success-paid'>{claimScreen}</div>
      </ReceiptContext.Provider>
    );
  return (
    <UpgradeConfirmation
      kind={view.kind}
      title={ready ? 'You’re on Jovie Pro.' : title}
      subtitle={
        ready
          ? countdown
            ? `${countdown.title}’s countdown is ready to share.`
            : 'Add your next release to get its countdown page.'
          : subtitle
      }
      primary={
        ready && !countdown
          ? {
              label: 'Add Release',
              href: APP_ROUTES.LIBRARY + '?view=releases&create=1',
            }
          : actions?.primary
      }
      secondary={ready ? null : actions?.secondary}
      badge={
        view.kind === 'success' &&
        billingData?.isPro &&
        isArtistVisibilityPlan(view.plan) &&
        !proofPending &&
        !needsProfile &&
        !preview?.artist.isVerified ? (
          <RequestBadge source='billing_success' />
        ) : null
      }
      status={view.kind === 'success' ? status : null}
      openCheckoutUrl={openCheckoutUrl}
      onCheckAgain={checkoutSessionId && !isSessionPlanPending ? retry : null}
      preview={preview ? <UpgradeProfilePreview preview={preview} /> : null}
    />
  );
}

function formatReceipt({
  total,
  currency,
  renewsAt,
  paymentStatus,
}: import('./use-checkout-confirmation').CheckoutReceipt) {
  if (
    paymentStatus !== 'paid' ||
    total === undefined ||
    !currency ||
    !renewsAt ||
    renewsAt * 1000 <= Date.now()
  )
    return null;
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency });
  const amount = money.format(
    total / 10 ** (money.resolvedOptions().maximumFractionDigits ?? 2)
  );
  return `Paid ${amount}. Renews ${new Date(renewsAt * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}.`;
}
