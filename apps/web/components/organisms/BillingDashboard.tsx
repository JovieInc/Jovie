'use client';

// @coverage-via apps/web/tests/components/BillingDashboard.test.tsx

import { QueryClientContext, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { QueryProvider } from '@/components/providers/QueryProvider';
import { ErrorBanner } from '@/features/feedback/ErrorBanner';
import { track } from '@/lib/analytics';
import { useNotifications } from '@/lib/hooks/useNotifications';
import {
  queryKeys,
  useBillingHistoryQuery,
  useBillingStatusQuery,
  useCancelSubscriptionMutation,
  usePricingOptionsQuery,
} from '@/lib/queries';
import { derivePlanGate } from '@/lib/queries/usePlanGate';
import { BillingActionsSection } from './billing/BillingActionsSection';
import { BillingHeader } from './billing/BillingHeader';
import { BillingHistorySection } from './billing/BillingHistorySection';
import { BillingLoadingSkeleton } from './billing/BillingLoadingSkeleton';
import { CurrentPlanCard } from './billing/CurrentPlanCard';
import { PlanComparisonSection } from './billing/PlanComparisonSection';
import { PriceLockNote } from './billing/PriceLockNote';

const BillingDashboardContent = memo(function BillingDashboardContent() {
  const { error: notifyError, success: notifySuccess } = useNotifications();
  const queryClient = useQueryClient();
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);

  const billingQuery = useBillingStatusQuery();
  const pricingQuery = usePricingOptionsQuery();
  const historyQuery = useBillingHistoryQuery();
  const cancelMutation = useCancelSubscriptionMutation();

  // A failed sibling must not stay behind the other query's skeleton.
  // Pricing 503s while billing status is still inside its deadline, and
  // `isLoading` is true for the whole pair until both settle.
  const hasError = billingQuery.isError || pricingQuery.isError;
  const isLoading =
    !hasError && (billingQuery.isLoading || pricingQuery.isLoading);

  useEffect(() => {
    if (hasError && !isLoading) {
      notifyError('Billing is temporarily unavailable.');
    }
  }, [hasError, isLoading, notifyError]);

  const defaultPriceId = pricingQuery.data?.options[0]?.priceId;

  const handleRefresh = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: queryKeys.billing.all });
  }, [queryClient]);

  const errorActions = useMemo(
    () => [
      { label: 'Retry', onClick: handleRefresh },
      { label: 'Contact Support', href: '/support' },
    ],
    [handleRefresh]
  );

  const handleCancelSubscription = useCallback(() => {
    track('subscription_cancel_confirmed', {
      source: 'billing_dashboard',
    });
    cancelMutation.mutate(undefined, {
      onSuccess: response => {
        // Cancellation is scheduled at end of current billing period (JOV-2180).
        // Surface the cancel-on date when Stripe returns it; otherwise fall
        // back to a generic period-end message.
        const cancelAtMs = response?.cancelAt
          ? Date.parse(response.cancelAt)
          : Number.NaN;
        const message = Number.isFinite(cancelAtMs)
          ? `Pro access continues until ${new Date(
              cancelAtMs
            ).toLocaleDateString(undefined, {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })} — cancellation scheduled.`
          : 'Pro access continues until the end of your billing period — cancellation scheduled.';
        notifySuccess(message);
        setCancelDialogOpen(false);
        track('subscription_cancelled', {
          source: 'billing_dashboard',
          cancelAtPeriodEnd: response?.cancelAtPeriodEnd === true,
        });
      },
    });
  }, [cancelMutation, notifySuccess]);

  const pricingOptions = pricingQuery.data?.options ?? [];

  if (isLoading) {
    return <BillingLoadingSkeleton />;
  }

  if (hasError || !billingQuery.data?.plan) {
    return (
      <ErrorBanner
        title='Billing is temporarily unavailable'
        description='We could not load your billing details. Please retry or visit the portal once the connection is restored.'
        actions={errorActions}
        testId='billing-error-state'
      />
    );
  }

  const billingInfo = billingQuery.data;
  const { plan, isPro } = derivePlanGate(billingInfo);
  const currentPlan = plan ?? billingQuery.data.plan;

  return (
    <div className='space-y-8'>
      {billingInfo?.stale && (
        <div className='flex items-start gap-2 rounded-lg border border-[color-mix(in_oklab,var(--linear-warning)_32%,var(--app-shell-frame-seam))] bg-[color-mix(in_oklab,var(--linear-warning)_10%,var(--app-shell-content-surface))] px-4 py-3 text-app text-primary-token shadow-none'>
          <AlertCircle
            className='mt-0.5 h-4 w-4 shrink-0 text-(--linear-warning)'
            aria-hidden='true'
          />
          <p>
            {billingInfo.staleReason ??
              'Billing details are temporarily unavailable. Displaying your latest saved status.'}
          </p>
        </div>
      )}

      <BillingHeader plan={currentPlan} />

      <PriceLockNote lock={pricingQuery.data?.priceLock} />

      {billingInfo && (
        <CurrentPlanCard
          billingInfo={billingInfo}
          defaultPriceId={defaultPriceId}
        />
      )}

      <PlanComparisonSection
        pricingOptions={pricingOptions}
        currentPlan={currentPlan}
        defaultPriceId={defaultPriceId}
      />

      {isPro && (
        <BillingActionsSection
          cancelDialogOpen={cancelDialogOpen}
          setCancelDialogOpen={setCancelDialogOpen}
          handleCancelSubscription={handleCancelSubscription}
          cancelMutationPending={cancelMutation.isPending}
        />
      )}

      <BillingHistorySection historyQuery={historyQuery} />
    </div>
  );
});

export const BillingDashboard = memo(function BillingDashboard() {
  const queryClient = useContext(QueryClientContext);

  if (!queryClient) {
    return (
      <QueryProvider>
        <BillingDashboardContent />
      </QueryProvider>
    );
  }

  return <BillingDashboardContent />;
});
