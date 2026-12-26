import { and, eq, gt } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { productUpdateSubscribers as subscribers } from '@/lib/db/schema/product-update-subscribers';
import { oldLink, page, retry, updates } from '@/lib/html/email-message';

async function verify(request: NextRequest, submit: boolean) {
  const token = request.nextUrl.searchParams.get('token');
  if (
    !token ||
    !/^([\da-f]{8})-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(token)
  )
    return oldLink(400, undefined, updates);
  try {
    const match = and(
      eq(subscribers.verificationToken, token),
      gt(subscribers.tokenExpiresAt, new Date())
    );
    const message = 'We’ll email you when Jovie changes';
    if (!submit) {
      const [pending] = await db
        .select({ id: subscribers.id })
        .from(subscribers)
        .where(match)
        .limit(1);
      if (!pending) return oldLink(410, undefined, updates);
      return page({
        title: 'What’s new in Jovie',
        message,
        primary: { label: 'Get Updates', submit: true },
      });
    }
    const [verified] = await db
      .update(subscribers)
      .set({
        verified: true,
        verificationToken: null,
        tokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(match)
      .returning({ id: subscribers.id });
    if (!verified) return oldLink(410, undefined, updates);
    return page({
      title: 'You’re on the list',
      message,
      primary: { label: 'See What’s New', href: '/changelog' },
    });
  } catch {
    return retry(500, submit);
  }
}
export function GET(request: NextRequest) {
  return verify(request, false);
}
export function POST(request: NextRequest) {
  return verify(request, true);
}
