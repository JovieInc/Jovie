'use client';

import { Button } from '@jovie/ui';
import { Check } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ClaimTerms } from '@/app/claim/ClaimTerms';
import { recordOnboardingUpgradeOfferDecision } from '@/app/onboarding/actions/upgrade-offer';
import { UpgradeConfirmation } from '@/components/organisms/billing/UpgradeConfirmation';
import {
  UpgradeHeading,
  UpgradeScreen,
} from '@/components/organisms/billing/UpgradeScreen';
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
  checkoutChatThreadId,
  isAppUpgradeReturn,
  normalizeUpgradeReturnTo,
} from '@/lib/billing/artist-presence-upgrade';

import { claim } from '@/lib/billing/offer/claims';
import {
  getAnnualSavingsPercent,
  hasFirstWeekOrUpcoming,
  paywall,
  paywallFor,
} from '@/lib/billing/offer/paywall';
import {
  CheckoutError,
  checkoutFailure,
  startCheckout,
} from '@/lib/billing/start-checkout';
import {
  findUpcomingRelease,
  type UpgradePreview,
} from '@/lib/billing/upgrade-preview';
import { normalizeOnboardingReturnTo } from '@/lib/onboarding/return-to';
import { cn } from '@/lib/utils';
import { formatAmount, formatAmountNoCents } from '@/lib/utils/format-number';
import { OfferPreview } from './OfferPreview';
import styles from './offer.module.css';

interface OnboardingCheckoutClientProps {
  readonly initialNow?: number;
  readonly emailCount?: number | null;
  readonly canRequestBadge?: boolean;
  readonly plan: PlanIntentTier;
  readonly profileId: string | null;
  readonly monthlyPriceId: string;
  readonly annualPriceId: string | null;
  readonly monthlyAmount: number;
  readonly annualAmount: number | null;
  readonly spotifyFollowers: number | null;
  readonly isDefaultUpsell: boolean;
  readonly profileLive?: boolean;
  readonly trialDaysRemaining?: number | null;
  readonly proofPending?: boolean;
  /** Already paying for this plan: say so instead of selling it again. */
  readonly alreadyOnPlan?: boolean;
  /** The artist’s own page. */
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
      'relative inline-flex min-h-11 cursor-pointer items-center rounded-full px-3 text-xs transition-colors focus-within:ring-2 focus-within:ring-(--color-focus-ring)',
      active
        ? 'bg-surface-2 text-primary-token'
        : 'text-tertiary-token hover:text-secondary-token'
    );
  return (
    <fieldset className='mt-3 flex items-center justify-center gap-1'>
      <legend className='sr-only'>{paywall.interval}</legend>
      <label className={option(!isAnnual)}>
        <input
          type='radio'
          name='billing-interval'
          className='sr-only'
          checked={!isAnnual}
          onChange={() => onSelect(false)}
        />
        {paywall.monthly}
      </label>
      <label className={option(isAnnual)}>
        <input
          type='radio'
          name='billing-interval'
          className='sr-only'
          checked={isAnnual}
          onChange={() => onSelect(true)}
        />
        {paywall.yearly(savingsPercent)}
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
  trialDaysRemaining = null,
  proofPending = false,
  alreadyOnPlan = false,
  initialNow,
  emailCount = null,
  canRequestBadge = false,
  preview = null,
}: OnboardingCheckoutClientProps) {
  const [now, setNow] = useState(() => initialNow ?? Date.now());
  const upcoming = findUpcomingRelease(preview?.releases ?? [], now);
  const offer = paywallFor({
    emailCount,
    canRequestBadge,
    releaseInWindow: hasFirstWeekOrUpcoming(preview?.releases ?? [], now),
  });
  const { version } = offer;
  useEffect(() => {
    if (!upcoming?.releaseDate) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(60_000, Date.parse(upcoming.releaseDate) - now)
    );
    return () => clearTimeout(timer);
  }, [now, upcoming]);
  const canClaimLive = Boolean((profileLive ?? !proofPending) && !proofPending);
  const searchParams = useSearchParams();
  const hasAnnualOption = annualPriceId !== null && annualAmount !== null;
  const annualSavingsPercent = hasAnnualOption
    ? getAnnualSavingsPercent(monthlyAmount, annualAmount)
    : 0;
  const [isAnnual, setIsAnnual] = useState(annualSavingsPercent > 25);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentPriceId =
    isAnnual && annualPriceId !== null ? annualPriceId : monthlyPriceId;
  const currentAmount =
    isAnnual && annualAmount !== null ? annualAmount : monthlyAmount;
  const interval = isAnnual ? 'year' : 'month';
  const price =
    currentAmount % 100
      ? formatAmount(currentAmount)
      : formatAmountNoCents(currentAmount);
  const terms = paywall.terms(price, interval);
  const trialTerms =
    trialDaysRemaining === null ? null : claim('billing.upgrade_during_trial');
  const target = searchParams.get('returnTo');
  const returnTo =
    searchParams.get('source') === 'intent' && isAppUpgradeReturn(target)
      ? normalizeUpgradeReturnTo(target)
      : normalizeOnboardingReturnTo(target);

  const shown = useRef(false);
  const skipping = useRef(false);
  useEffect(() => {
    if (alreadyOnPlan || shown.current) return;
    shown.current = true;
    track('onboarding_checkout_shown', {
      plan,
      has_spotify: !!spotifyFollowers,
      has_annual: !!hasAnnualOption,
      version,
      intent_source: isDefaultUpsell ? 'upsell_intercept' : 'paid_intent',
    });
    rememberProofClaimAttribution();
    if (hasStoredProofClaimAttribution()) {
      emitProofClaimEvent(PROOF_CLAIM_FUNNEL_EVENTS.CHECKOUT, {
        plan,
        source: 'onboarding_checkout',
      });
    }
  }, [
    version,
    alreadyOnPlan,
    plan,
    spotifyFollowers,
    hasAnnualOption,
    isDefaultUpsell,
  ]);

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
      skipping.current = false;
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

  async function handleCheckout() {
    setIsLoading(true);
    setError(null);

    track('onboarding_checkout_initiated', {
      plan,
      price_id: currentPriceId,
      interval,
      version,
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
        source: checkoutChatThreadId(returnTo) ? 'in_app' : 'onboarding',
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
  }

  async function handleSkip() {
    if (skipping.current) return;
    skipping.current = true;
    track('onboarding_checkout_skipped', {
      plan,
      version,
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
  }

  if (alreadyOnPlan) {
    return (
      <UpgradeConfirmation
        kind='success'
        title={paywall.onPlan}
        subtitle=''
        primary={{ label: paywall.continue, href: returnTo }}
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
          className='relative inline-flex min-h-11 items-center rounded-full text-sm text-secondary-token transition-colors hover:text-secondary-token focus-ring-themed disabled:opacity-50 before:absolute before:left-1/2 before:top-1/2 before:h-full before:min-h-11 before:min-w-11 before:w-full before:-translate-x-1/2 before:-translate-y-1/2 before:content-empty'
        >
          {paywall.exit}
        </button>
      }
      wide
    >
      <UpgradeHeading>{offer.title}</UpgradeHeading>
      <p className='mt-2 max-w-full px-2.5 text-pretty text-balance text-mid leading-normal text-secondary-token md:mt-3 md:text-lg md:leading-6'>
        {offer.subtitle}
      </p>
      <div className='mt-4 flex w-full flex-col items-center justify-center md:mt-11 md:flex-row md:items-start md:gap-6 lg:gap-16'>
        {preview && <OfferPreview preview={preview} now={now} />}
        <div className={cn(styles.offer, 'relative w-full text-left md:pt-3')}>
          <div className={styles.card}>
            <div className='flex flex-wrap items-baseline justify-between gap-x-2'>
              <h2 className='text-balance text-base font-semibold'>
                {paywall.name}
              </h2>
              {currentPriceId && (
                <p className='flex items-baseline gap-2'>
                  <span
                    className={styles.price}
                    data-testid='onboarding-checkout-price'
                  >
                    {price}
                  </span>
                  <span
                    className='text-sm text-secondary-token'
                    data-testid='onboarding-checkout-cadence'
                  >
                    {paywall.cadence(interval)}
                  </span>
                </p>
              )}
            </div>
            {currentPriceId ? (
              <>
                {hasAnnualOption ? (
                  <BillingIntervalSelector
                    isAnnual={isAnnual}
                    savingsPercent={annualSavingsPercent}
                    onSelect={setIsAnnual}
                  />
                ) : null}
                <Button
                  onClick={handleCheckout}
                  disabled={isLoading}
                  variant='primary'
                  size='sm'
                  className='mt-3.5 w-full rounded-full md:mt-5'
                  aria-busy={isLoading}
                  data-testid='onboarding-checkout-start'
                >
                  {isLoading ? paywall.opening : paywall.button}
                </Button>
                {slowUrl ? (
                  <p
                    role='status'
                    className='mt-3 text-xs text-secondary-token'
                  >
                    {paywall.slow}{' '}
                    <a className='underline' href={slowUrl}>
                      {paywall.stripeLink}
                    </a>
                  </p>
                ) : null}
                {error ? (
                  <p role='alert' className='mt-3 text-xs text-error'>
                    {error}
                  </p>
                ) : null}

                <p
                  className='mt-2.5 text-center text-pretty text-xs leading-5 text-secondary-token'
                  data-testid='onboarding-checkout-terms'
                >
                  {terms}
                </p>
                {trialTerms ? (
                  <p
                    className='mt-1 text-center text-pretty text-xs leading-5 text-secondary-token'
                    data-testid='onboarding-checkout-trial'
                  >
                    {trialTerms}
                  </p>
                ) : null}
              </>
            ) : (
              <p role='alert' className='mt-4 text-pretty'>
                {paywall.unavailable}{' '}
                <button
                  type='button'
                  className='min-h-11 underline'
                  onClick={() => globalThis.location.reload()}
                >
                  {paywall.retry}
                </button>
              </p>
            )}
            <ul
              className='mt-3.5 grid gap-2 text-sm leading-5 md:mt-5 md:gap-3.5'
              data-testid='onboarding-checkout-offer-lines'
            >
              {offer.lines.map(line => (
                <li key={line.id} className='flex gap-3 wrap-anywhere'>
                  <Check aria-hidden size={16} className='mt-0.5 shrink-0' />
                  <div>
                    {line.title}
                    <span className='hidden text-sm text-tertiary-token md:block'>
                      {line.detail}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
          <div className='mt-3.5 space-y-1.5 px-2 text-xs leading-normal text-secondary-token md:mt-5 md:px-1'>
            {proofPending && (
              <ClaimTerms checkout className='text-xs leading-normal' />
            )}
            <p>{paywall.free}</p>
          </div>
        </div>
      </div>
    </UpgradeScreen>
  );
}
