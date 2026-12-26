import 'server-only';
import { NextResponse } from 'next/server';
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
      }).catch(error => {
        options();
        captureRevenueSpineFailure({
          stage: 'checkout',
          severity: 'blocked',
          userId,
          error,
        });
        return handleError(error);
      }),
      timeout,
    ]);
  } catch (error) {
    if (error !== expired) throw error;
    captureRevenueSpineFailure({
      stage: 'checkout',
      severity: 'blocked',
      failureCode: 'timeout',
      userId,
    });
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
