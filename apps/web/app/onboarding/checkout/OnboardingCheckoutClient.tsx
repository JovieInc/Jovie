'use client';

import { Button } from '@jovie/ui';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ClaimTerms } from '@/app/claim/ClaimTerms';
import { recordOnboardingUpgradeOfferDecision } from '@/app/onboarding/actions/upgrade-offer';
import { UpgradeConfirmation } from '@/components/organisms/billing/UpgradeConfirmation';
import { UpgradeScreen } from '@/components/organisms/billing/UpgradeScreen';
import { APP_ROUTES } from '@/constants/routes';
import {
  emitProofClaimEvent,
  hasStoredProofClaimAttribution,
  rememberProofClaimAttribution,
} from '@/lib/acquisition/proof-claim-client';
import { PROOF_CLAIM_FUNNEL_EVENTS } from '@/lib/acquisition/proof-claim-funnel';
import { track } from '@/lib/analytics';
import { buildProtectedAuthRedirectUrl } from '@/lib/auth/build-auth-route-url';
import { clearPlanIntent, type PlanIntentTier } from '@/lib/auth/plan-intent';
import {
  cadencePhrase,
  checkoutTerms,
  requireClaim,
} from '@/lib/billing/offer/claims';
import {
  CheckoutError,
  checkoutFailure,
  startCheckout,
} from '@/lib/billing/start-checkout';
import type { UpgradePreview } from '@/lib/billing/upgrade-preview';
import { getEntitlements } from '@/lib/entitlements/registry';
import { normalizeOnboardingReturnTo } from '@/lib/onboarding/return-to';
import { cn } from '@/lib/utils';
import { formatAmountNoCents } from '@/lib/utils/format-number';
import {
  checkoutStartLabel,
  getAnnualSavingsPercent,
  UPGRADE_ACTIVE_SUMMARY,
  UPGRADE_OFFER_LINES,
} from './checkout-copy';

// The artist's live page template is heavy; it loads after the offer paints
// so the upgrade page's first JavaScript stays inside its route budget.
const UpgradeProfilePreview = dynamic(
  () =>
    import('@/components/organisms/billing/UpgradeProfilePreview').then(
      module => module.UpgradeProfilePreview
    ),
  { ssr: false, loading: () => null }
);

interface OnboardingCheckoutClientProps {
  readonly plan: PlanIntentTier;
  readonly profileId: string | null;
  readonly monthlyPriceId: string;
  readonly annualPriceId: string | null;
  readonly monthlyAmount: number;
  readonly annualAmount: number | null;
  readonly spotifyFollowers: number | null;
  readonly isDefaultUpsell: boolean;
  readonly profileLive?: boolean;
  readonly proofPending?: boolean;
  /** Already paying for this plan: say so instead of selling it again. */
  readonly alreadyOnPlan?: boolean;
  /** The artist's own page, drawn below the offer. */
  readonly preview?: UpgradePreview | null;
}

interface BillingIntervalSelectorProps {
  readonly isAnnual: boolean;
  readonly savingsPercent: number;
  readonly onSelect: (isAnnual: boolean) => void;
}

function BillingIntervalSelector({
  isAnnual,
  savingsPercent,
  onSelect,
}: BillingIntervalSelectorProps) {
  const option = (active: boolean) =>
    cn(
      'relative inline-flex min-h-7 cursor-pointer items-center rounded-full px-3 text-xs transition-colors focus-within:ring-2 focus-within:ring-(--color-focus-ring)',
      active
        ? 'bg-surface-2 text-primary-token'
        : 'text-tertiary-token hover:text-secondary-token'
    );
  return (
    <fieldset className='mt-3 flex items-center justify-center gap-1'>
      <legend className='sr-only'>Billing interval</legend>
      <label className={option(!isAnnual)}>
        <input
          type='radio'
          name='billing-interval'
          className='sr-only'
          checked={!isAnnual}
          onChange={() => onSelect(false)}
        />
        Monthly
      </label>
      <label className={option(isAnnual)}>
        <input
          type='radio'
          name='billing-interval'
          className='sr-only'
          checked={isAnnual}
          onChange={() => onSelect(true)}
        />
        {`Yearly, save ${savingsPercent}%`}
      </label>
    </fieldset>
  );
}

export function OnboardingCheckoutClient({
  plan,
  profileId,
  monthlyPriceId,
  annualPriceId,
  monthlyAmount,
  annualAmount,
  spotifyFollowers,
  isDefaultUpsell,
  profileLive,
  proofPending = false,
  alreadyOnPlan = false,
  preview = null,
}: OnboardingCheckoutClientProps) {
  const canClaimLive = Boolean((profileLive ?? !proofPending) && !proofPending);
  const searchParams = useSearchParams();
  const hasAnnualOption = annualPriceId !== null && annualAmount !== null;
  const annualSavingsPercent = hasAnnualOption
    ? getAnnualSavingsPercent(monthlyAmount, annualAmount)
    : 0;
  const [isAnnual, setIsAnnual] = useState(annualSavingsPercent > 25);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const planName = getEntitlements(plan).marketing.displayName;
  const currentPriceId =
    isAnnual && annualPriceId !== null ? annualPriceId : monthlyPriceId;
  const currentAmount =
    isAnnual && annualAmount !== null ? annualAmount : monthlyAmount;
  const interval = isAnnual ? 'year' : 'month';
  const price = formatAmountNoCents(currentAmount);
  const terms = checkoutTerms(interval);
  const returnTo = normalizeOnboardingReturnTo(searchParams.get('returnTo'));

  useEffect(() => {
    if (alreadyOnPlan) return;
    track('onboarding_checkout_shown', {
      plan,
      has_spotify: !!spotifyFollowers,
      has_annual: !!hasAnnualOption,
      intent_source: isDefaultUpsell ? 'upsell_intercept' : 'paid_intent',
    });
    rememberProofClaimAttribution();
    if (hasStoredProofClaimAttribution()) {
      emitProofClaimEvent(PROOF_CLAIM_FUNNEL_EVENTS.CHECKOUT, {
        plan,
        source: 'onboarding_checkout',
      });
    }
  }, [alreadyOnPlan, plan, spotifyFollowers, hasAnnualOption, isDefaultUpsell]);

  const [slowUrl, setSlowUrl] = useState<string | null>(null);
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );
  useEffect(() => {
    if (alreadyOnPlan) return;
    const prepare = () => {
      void fetch('/api/stripe/checkout/prepare', { method: 'POST' }).catch(
        () => {}
      );
    };
    if (typeof globalThis.requestIdleCallback === 'function') {
      const id = globalThis.requestIdleCallback(prepare);
      return () => globalThis.cancelIdleCallback(id);
    }
    const timer = setTimeout(prepare, 1000);
    return () => clearTimeout(timer);
  }, [alreadyOnPlan]);

  useEffect(() => {
    const reset = () => {
      clearTimeout(redirectTimer.current);
      setSlowUrl(null);
      setIsLoading(false);
    };
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) reset();
    };
    globalThis.addEventListener('pagehide', reset);
    globalThis.addEventListener('pageshow', resume);
    return () => {
      clearTimeout(redirectTimer.current);
      globalThis.removeEventListener('pagehide', reset);
      globalThis.removeEventListener('pageshow', resume);
    };
  }, []);

  const handleCheckout = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    track('onboarding_checkout_initiated', {
      plan,
      price_id: currentPriceId,
      interval,
      intent_source: isDefaultUpsell ? 'upsell_intercept' : 'paid_intent',
    });
    if (profileId) {
      void recordOnboardingUpgradeOfferDecision(
        profileId,
        'accepted',
        plan
      ).catch(() => {});
    }

    try {
      const data = await startCheckout({
        priceId: currentPriceId,
        humanConfirmed: true,
        returnTo,
        source: 'onboarding',
        ...(proofPending ? { proofTermsShown: true } : {}),
        ...(!canClaimLive && { showBillingReceipt: true }),
      });
      globalThis.location.href = data.url;
      redirectTimer.current = setTimeout(() => {
        if (document.visibilityState === 'visible') {
          setSlowUrl(data.url);
          data.slowRedirect();
        }
      }, 8000);
    } catch (err) {
      if (err instanceof CheckoutError && err.status === 401) {
        globalThis.location.href = buildProtectedAuthRedirectUrl(
          APP_ROUTES.SIGNIN,
          APP_ROUTES.ONBOARDING_CHECKOUT,
          globalThis.location.search
        );
        return;
      }
      setError(err instanceof CheckoutError ? err.message : checkoutFailure);
      setIsLoading(false);
    }
  }, [
    plan,
    profileId,
    currentPriceId,
    interval,
    isDefaultUpsell,
    returnTo,
    canClaimLive,
    proofPending,
  ]);

  const handleSkip = useCallback(async () => {
    track('onboarding_checkout_skipped', {
      plan,
      intent_source: isDefaultUpsell ? 'upsell_intercept' : 'paid_intent',
    });
    if (profileId) {
      // Give the dismissal time to persist before navigating away, but never
      // trap a free artist on the offer if the analytics sink is unavailable.
      await Promise.race([
        recordOnboardingUpgradeOfferDecision(
          profileId,
          'dismissed',
          plan
        ).catch(() => null),
        new Promise(resolve => setTimeout(resolve, 2500)),
      ]);
    }
    clearPlanIntent();
    globalThis.location.href = returnTo;
  }, [isDefaultUpsell, plan, profileId, returnTo]);

  const previewNode = preview ? (
    <UpgradeProfilePreview preview={preview} />
  ) : null;

  if (alreadyOnPlan) {
    return (
      <UpgradeConfirmation
        kind='success'
        title={`You're on ${planName}`}
        subtitle={UPGRADE_ACTIVE_SUMMARY}
        primary={{ label: 'Continue', href: returnTo }}
        preview={previewNode}
      />
    );
  }

  return (
    <UpgradeScreen
      data-testid='onboarding-checkout'
      back={
        <button
          type='button'
          onClick={handleSkip}
          disabled={isLoading}
          data-testid='onboarding-checkout-skip'
          className='relative inline-flex min-h-7 items-center rounded-full px-2 text-xs text-tertiary-token transition-colors hover:text-secondary-token focus-ring-themed disabled:opacity-50 before:absolute before:left-1/2 before:top-1/2 before:h-full before:min-h-11 before:min-w-11 before:w-full before:-translate-x-1/2 before:-translate-y-1/2 before:content-empty'
        >
          Not Now
        </button>
      }
      preview={previewNode}
    >
      <h1 className='text-balance text-sm text-secondary-token'>{planName}</h1>
      <p className='mt-1 flex items-baseline justify-center gap-2'>
        <span
          className='text-5xl font-medium tracking-tight tabular-nums text-primary-token'
          data-testid='onboarding-checkout-price'
        >
          {price}
        </span>
        <span
          className='text-sm text-tertiary-token'
          data-testid='onboarding-checkout-cadence'
        >
          {cadencePhrase(interval)}
        </span>
      </p>
      {hasAnnualOption ? (
        <BillingIntervalSelector
          isAnnual={isAnnual}
          savingsPercent={annualSavingsPercent}
          onSelect={setIsAnnual}
        />
      ) : null}
      <ul
        className='mt-4 space-y-1 text-sm text-secondary-token'
        data-testid='onboarding-checkout-offer-lines'
      >
        {UPGRADE_OFFER_LINES.map(line => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <Button
        onClick={handleCheckout}
        disabled={isLoading}
        variant='primary'
        size='lg'
        className='mt-6'
        aria-busy={isLoading}
        data-testid='onboarding-checkout-start'
      >
        {isLoading ? 'Opening Checkout…' : checkoutStartLabel(price)}
      </Button>
      {slowUrl ? (
        <p role='status' className='mt-3 text-xs text-secondary-token'>
          Stripe is taking a while to open.{' '}
          <a className='underline' href={slowUrl}>
            Continue to Stripe
          </a>
        </p>
      ) : null}
      {error ? (
        <p role='alert' className='mt-3 text-xs text-error'>
          {error}
        </p>
      ) : null}
      {terms ? (
        <p
          className='mt-3 text-xs text-tertiary-token'
          data-testid='onboarding-checkout-terms'
        >
          {terms}
        </p>
      ) : null}
      <p className='mt-1 text-xs tabular-nums text-tertiary-token'>
        {requireClaim('price.free')}
      </p>
      {proofPending ? (
        <ClaimTerms className='mt-4 text-xs leading-5 text-tertiary-token' />
      ) : null}
    </UpgradeScreen>
  );
}
