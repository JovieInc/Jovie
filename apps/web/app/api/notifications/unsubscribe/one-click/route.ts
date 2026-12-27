/**
 * RFC 8058 One-Click Unsubscribe Endpoint
 *
 * Receives POST requests from email clients (Gmail, Outlook) when users click
 * the unsubscribe button in the email UI. The token in the URL query param
 * encodes subscriberId + email, HMAC-signed.
 *
 * Body: List-Unsubscribe=One-Click (per RFC 8058)
 * Query: ?token=<signed-token>
 *
 * Sets unsubscribedAt instead of deleting the row (soft delete for compliance).
 */

import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { db } from '@/lib/db';
import { notificationSubscriptions } from '@/lib/db/schema/analytics';
import { verifyOneClickUnsubscribeToken } from '@/lib/email/one-click-unsubscribe-token';
import { logger } from '@/lib/utils/logger';

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const url = new URL(request.url);
    const token = url.searchParams.get('token');

    if (!token) {
      return NextResponse.json({ error: 'Missing token' }, { status: 400 });
    }

    const decoded = verifyOneClickUnsubscribeToken(token);
    if (!decoded) {
      return NextResponse.json(
        { error: 'Invalid or expired token' },
        { status: 400 }
      );
    }

    const { subscriberId, email } = decoded;

    // Soft delete: set unsubscribedAt instead of deleting
    const result = await db
      .update(notificationSubscriptions)
      .set({ unsubscribedAt: new Date() })
      .where(
        and(
          eq(notificationSubscriptions.id, subscriberId),
          eq(notificationSubscriptions.channel, 'email'),
          drizzleSql`lower(${notificationSubscriptions.email}) = ${email.toLowerCase()}`
        )
      )
      .returning({ id: notificationSubscriptions.id });

    if (result.length === 0) {
      logger.warn('One-click unsubscribe: subscription not found', {
        subscriberId,
      });
    }

    // RFC 8058 requires 200 OK regardless of whether the subscription existed
    return NextResponse.json({ ok: true });
  } catch (error) {
    logger.error('One-click unsubscribe failed', { error });
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}

// A GET prefetch never changes consent. Only the visible link has a fragment,
// so inspecting the RFC header URL in a browser cannot initiate the POST.
export function GET() {
  const nonce = crypto.randomUUID();
  return new Response(
    `<!doctype html><html lang="en"><head><title>Jovie Alerts</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark"></head>
<body><main id="status" role="status">Open the unsubscribe link in your email with JavaScript enabled.</main>
<script nonce="${nonce}">
const token=location.hash.slice(1);
if(token){
 const message=document.getElementById('status');
 message.textContent='Unsubscribing…';
 const failed='Could not unsubscribe. Open the link in your email again.';
 fetch(location.pathname+'?token='+encodeURIComponent(token),{
 method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'List-Unsubscribe=One-Click'
 }).then(response=>{message.textContent=response.ok?'You’re unsubscribed from this artist’s email alerts.':failed})
 .catch(()=>{message.textContent=failed});
}
</script></body></html>`,
    {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'`,
      },
    }
  );
}
