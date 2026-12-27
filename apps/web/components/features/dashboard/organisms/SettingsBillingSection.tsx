'use client';

import { CreditCard, FileText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { StateNotice } from '@/components/molecules/StateNotice';
import { SettingsPanel } from '@/components/molecules/settings/SettingsPanel';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { APP_ROUTES } from '@/constants/routes';
import { useSessionSafe } from '@/hooks/useJovieAuth';
import { trialEndedLine, trialStatusLine } from '@/lib/billing/offer';
import { upgradeOfferHref } from '@/lib/billing/upgrade-offer-href';
import {
  getEffectivePlan,
  getPlanDisplayName,
} from '@/lib/entitlements/registry';
import { useBillingStatusQuery, usePortalMutation } from '@/lib/queries';

function resolvePlanLabel(
  plan: string | null | undefined,
  isPro: boolean
): string {
  return getPlanDisplayName(getEffectivePlan(plan, isPro));
}

const TRIAL_END_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

function formatTrialEnd(trialEndsAt: string | null | undefined): string | null {
  if (!trialEndsAt) return null;
  const date = new Date(trialEndsAt);
  return Number.isNaN(date.getTime()) ? null : TRIAL_END_FORMAT.format(date);
}

export function SettingsBillingSection() {
  const router = useRouter();
  const { isLoaded: isSessionLoaded, isSignedIn } = useSessionSafe();
  const {
    data: billingData,
    isLoading: queryLoading,
    isError: billingError,
    isFetching: billingFetching,
    refetch: refetchBilling,
  } = useBillingStatusQuery({
    enabled: isSessionLoaded && isSignedIn,
  });
  // The query waits for the session, and a waiting query reports no loading, so
  // the first paint would call billing unavailable.
  const billingLoading = !isSessionLoaded || queryLoading;
  const portalMutation = usePortalMutation();
  const [retrying, setRetrying] = useState(false);

  const billingUnavailable =
    retrying || billingError || (!billingLoading && !billingData);
  const retryPending = retrying || (billingUnavailable && billingFetching);
  const isPro = billingData?.isPro ?? false;
  const hasStripeCustomer = billingData?.hasStripeCustomer ?? false;
  const isStale = billingData?.stale ?? false;
  // /api/billing/status reports the effective plan, which is `free` for an
  // unpaid trial, so an active trial is read from its end date instead.
  const trialEndsAt = billingData?.trialEndsAt ?? null;
  const isTrial =
    !isPro &&
    trialEndsAt !== null &&
    new Date(trialEndsAt).getTime() > Date.now();
  const planLabel = isTrial
    ? getPlanDisplayName('trial')
    : resolvePlanLabel(billingData?.plan, isPro);
  const canOpenPortal = hasStripeCustomer;
  // Opening checkout once already makes a Stripe customer, so only a
  // subscription (or a plan we can't read right now) is managed there. Everyone else
  // gets a way to buy.
  const managesInStripe =
    canOpenPortal &&
    (isPro || isStale || Boolean(billingData?.stripeSubscriptionId));
  const failed =
    !billingUnavailable &&
    !billingLoading &&
    !isStale &&
    !isPro &&
    canOpenPortal &&
    billingData?.cardFailed;
  const ended =
    !billingUnavailable &&
    !billingLoading &&
    !failed &&
    !isStale &&
    !isPro &&
    !canOpenPortal &&
    trialEndsAt &&
    Date.parse(trialEndsAt) <= Date.now()
      ? formatTrialEnd(trialEndsAt)
      : null;
  const title = billingUnavailable
    ? 'Billing unavailable'
    : billingLoading
      ? 'Loading billing'
      : failed
        ? getPlanDisplayName('pro')
        : `${planLabel} plan`;
  const detail = billingUnavailable
    ? 'We couldn’t load your plan. Try again.'
    : billingLoading
      ? 'Syncing'
      : failed
        ? 'Off since your card didn’t go through'
        : isStale
          ? 'Cached'
          : isPro
            ? 'Active'
            : isTrial
              ? trialStatusLine(formatTrialEnd(trialEndsAt))
              : undefined;
  const primaryActionLabel = billingUnavailable
    ? 'Retry billing'
    : managesInStripe
      ? 'Manage in Stripe'
      : 'Get Pro';

  const openBillingPortal = () =>
    portalMutation.mutate(undefined, {
      onSuccess: data => {
        globalThis.location.href = data.url;
      },
    });

  const handleBilling = async () => {
    if (billingLoading || retryPending) {
      return;
    }

    if (billingUnavailable) {
      setRetrying(true);
      try {
        await refetchBilling();
      } finally {
        setRetrying(false);
      }
      return;
    }

    if (managesInStripe) {
      openBillingPortal();
    } else {
      router.push(upgradeOfferHref(APP_ROUTES.SETTINGS_BILLING));
    }
  };

  const openPortal = {
    onClick: openBillingPortal,
    pending: portalMutation.isPending,
  };
  return (
    <SettingsPanel title='Plan'>
      {ended ? (
        <UpgradeButton
          className='min-h-24 sm:min-h-14'
          notice={{ shape: 'row', title: trialEndedLine(ended) }}
        />
      ) : (
        <StateNotice
          state={failed ? 'card-failed' : 'list'}
          className='min-h-24 sm:min-h-14'
          icon={<CreditCard aria-hidden />}
          title={title}
          detail={detail}
          urgent={failed}
          action={failed ? { ...openPortal, label: 'Update Card' } : undefined}
          quiet={
            failed
              ? undefined
              : {
                  onClick: handleBilling,
                  label: primaryActionLabel,
                  pending:
                    portalMutation.isPending || billingLoading || retryPending,
                }
          }
        />
      )}
      {canOpenPortal && !billingUnavailable && !billingLoading ? (
        <StateNotice
          state='list'
          title='Receipts'
          icon={<FileText aria-hidden />}
          quiet={{ ...openPortal, label: 'Open' }}
        />
      ) : null}
      {isStale && billingData?.staleReason ? (
        <p className='text-app text-secondary-token'>
          {billingData.staleReason}
        </p>
      ) : null}
      {portalMutation.error ? (
        <p role='alert' className='text-app text-secondary-token'>
          {portalMutation.error instanceof Error
            ? portalMutation.error.message
            : 'Failed to open billing portal'}
        </p>
      ) : null}
    </SettingsPanel>
  );
}
