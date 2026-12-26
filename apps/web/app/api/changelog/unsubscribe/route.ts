import { and, eq, isNull } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { productUpdateSubscribers as subscribers } from '@/lib/db/schema/product-update-subscribers';
import { ask, done, oldLink, retry, updates } from '@/lib/html/email-message';

async function unsubscribe(request: NextRequest, submit: boolean) {
  const token = request.nextUrl.searchParams.get('token');
  if (
    !token ||
    !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(token)
  )
    return oldLink(400, undefined, updates);
  try {
    const match = eq(subscribers.unsubscribeToken, token);
    const [subscriber] = await db
      .select({ unsubscribedAt: subscribers.unsubscribedAt })
      .from(subscribers)
      .where(match)
      .limit(1);
    if (!subscriber && !submit) return oldLink(410, undefined, updates);
    if (subscriber && !subscriber.unsubscribedAt) {
      if (!submit) return ask('What’s new in Jovie', undefined, '/changelog');
      await db
        .update(subscribers)
        .set({ unsubscribedAt: new Date(), updatedAt: new Date() })
        .where(and(match, isNull(subscribers.unsubscribedAt)));
    }
    return done('No more emails about what’s new');
  } catch {
    return retry(500, submit);
  }
}

export function GET(request: NextRequest) {
  return unsubscribe(request, false);
}
// The same POST serves the browser form and RFC 8058 clients.
export function POST(request: NextRequest) {
  return unsubscribe(request, true);
}
