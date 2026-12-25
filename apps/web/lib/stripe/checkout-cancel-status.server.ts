import 'server-only';

import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { APP_ROUTES } from '@/constants/routes';
import { getCachedAuth } from '@/lib/auth/cached';
import { stripe } from '@/lib/stripe/client';

const ATTEMPT_PATTERN = /^[a-f0-9]{24}$/u;
const SESSION_ID_PATTERN = /^cs_(?:live|test)_[a-zA-Z0-9]{1,200}$/u;

export type CheckoutCancelStatus = 'unpaid' | 'paid' | 'unknown';

export function checkoutCancelAttempt(idempotencyKey: string): string {
  return createHash('sha256')
    .update(`checkout-cancel:${idempotencyKey}`)
    .digest('hex')
    .slice(0, 24);
}

export function checkoutCancelCookie(attempt: string): string {
  return `jovie_checkout_cancel_${attempt}`;
}

export function setCheckoutCancelCookie(
  response: NextResponse,
  attempt: string,
  sessionId: string,
  origin: string
): void {
  response.cookies.set(checkoutCancelCookie(attempt), sessionId, {
    path: APP_ROUTES.BILLING_CANCEL,
    httpOnly: true,
    secure: new URL(origin).protocol === 'https:',
    sameSite: 'lax',
    maxAge: 48 * 60 * 60,
  });
}

export async function readCheckoutCancelStatus(
  attempt: string | string[] | undefined
): Promise<CheckoutCancelStatus> {
  if (typeof attempt !== 'string' || !ATTEMPT_PATTERN.test(attempt)) {
    return 'unknown';
  }
  try {
    const { userId } = await getCachedAuth({ session: 'fresh' });
    if (!userId) return 'unknown';
    const sessionId = (await cookies()).get(
      checkoutCancelCookie(attempt)
    )?.value;
    if (!sessionId || !SESSION_ID_PATTERN.test(sessionId)) return 'unknown';

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (
      session.mode !== 'subscription' ||
      session.metadata?.clerk_user_id !== userId ||
      !session.cancel_url ||
      new URL(session.cancel_url).searchParams.get('attempt') !== attempt
    ) {
      return 'unknown';
    }

    if (session.status === 'complete' && session.payment_status === 'paid') {
      return 'paid';
    }
    if (session.status === 'expired' && session.payment_status === 'unpaid') {
      return 'unpaid';
    }
  } catch {
    // The cancel return alone gives no evidence about money movement.
  }
  return 'unknown';
}
