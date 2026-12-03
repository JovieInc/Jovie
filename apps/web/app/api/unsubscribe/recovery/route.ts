import { type NextRequest, NextResponse } from 'next/server';
import {
  recoveryUnsubscribeConfirmation,
  recoveryUnsubscribePage,
} from '@/lib/email/templates/recovery-unsubscribe';
import { verifyUnsubscribeToken } from '@/lib/email/unsubscribe-token';
import { addSuppression } from '@/lib/notifications/suppression';

const HEADERS = { 'Cache-Control': 'no-store', 'Content-Type': 'text/html' };

/** Confirmation page. Mail scanners that prefetch links must not unsubscribe. */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token');
  if (!token || !verifyUnsubscribeToken(token)) {
    return new NextResponse(
      recoveryUnsubscribePage('This link is invalid or has expired.'),
      {
        status: 400,
        headers: HEADERS,
      }
    );
  }
  return new NextResponse(recoveryUnsubscribeConfirmation(token), {
    headers: HEADERS,
  });
}

/** Also serves RFC 8058 one-click (POST with List-Unsubscribe=One-Click). */
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token');
  const email = token ? verifyUnsubscribeToken(token) : null;
  if (!email) {
    return new NextResponse(
      recoveryUnsubscribePage('This link is invalid or has expired.'),
      {
        status: 400,
        headers: HEADERS,
      }
    );
  }
  const result = await addSuppression(
    email,
    'user_request',
    'recovery_unsubscribe',
    {
      metadata: { notes: 'Unsubscribed via recovery email link' },
    }
  );
  if (!result.success) {
    return new NextResponse(
      recoveryUnsubscribePage('Something went wrong. Please try again.'),
      {
        status: 500,
        headers: HEADERS,
      }
    );
  }
  return new NextResponse(
    recoveryUnsubscribePage('You are unsubscribed. No more of these.'),
    {
      headers: HEADERS,
    }
  );
}
