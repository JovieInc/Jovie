import 'server-only';
import { NextResponse } from 'next/server';
import { checkoutAlert } from '@/lib/founder-alerts/server';
import { IdempotencyError } from '@/lib/idempotency';
import { scheduleAfter } from '@/lib/next/schedule-after';
import { captureRevenueSpineFailure } from '@/lib/observability/revenue-spine';
import type { CheckoutOptions } from './checkout-sessions';

export async function withCheckoutBudget(
  run: (
    options: CheckoutOptions,
    identify: (id: string) => void
  ) => Promise<Response>,
  handleError: (error: unknown) => Promise<Response>
) {
  let userId: string | null = null;
  const budget = 9000;
  const deadline = Date.now() + budget;
  const expired = new DOMException('Checkout deadline', 'TimeoutError');
  const options = () => {
    const timeout = deadline - Date.now();
    if (timeout <= 0) throw expired;
    return { timeout, maxNetworkRetries: 0 };
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(expired), budget);
  });
  try {
    return await Promise.race([
      run(options, id => {
        userId = id;
      }).catch(async error => {
        options();
        if (!(error instanceof IdempotencyError)) {
          captureRevenueSpineFailure({
            reportingOwner: 'checkout-route',
            stage: 'checkout',
            severity: 'blocked',
            userId,
            error,
          });
        }
        const response = await handleError(error);
        if (userId && response.status >= 500) checkoutAlert(userId, false);
        return response;
      }),
      timeout,
    ]);
  } catch (error) {
    if (error !== expired) throw error;
    captureRevenueSpineFailure({
      reportingOwner: 'checkout-route',
      stage: 'checkout',
      severity: 'blocked',
      failureCode: 'timeout',
      userId,
    });
    if (userId) checkoutAlert(userId, false);
    return NextResponse.json(
      { code: 'checkout_slow' },
      {
        status: 503,
        headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' },
      }
    );
  } finally {
    clearTimeout(timer);
  }
}

export function afterCheckout(userId: string, ...writes: Array<() => unknown>) {
  scheduleAfter(async () => {
    await Promise.all(
      writes.map(async write => {
        try {
          await write();
        } catch (error) {
          captureRevenueSpineFailure({
            reportingOwner: 'checkout-route',
            stage: 'checkout',
            severity: 'degraded',
            userId,
            error,
          });
        }
      })
    );
  });
}
