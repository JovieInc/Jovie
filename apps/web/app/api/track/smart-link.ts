import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { isSmartLinkCrawler } from '@/lib/analytics/smart-link-admission';
import { db } from '@/lib/db';
import { serverAnalyticsEvents as views } from '@/lib/db/schema/analytics';
import { smartLinks } from '@/lib/db/schema/smart-links';
import { trackServerEvent } from '@/lib/server-analytics';
import { detectBot } from '@/lib/utils/bot-detection';

const tap = z.object({
  smartLinkViewId: z.uuid(),
  linkType: z.literal('listen'),
  handle: z.string().min(1).nullable(),
  target: z.string().min(1).max(128),
});

// Only a previously admitted /l view can supply the code. Neither a client
// slug nor a profile handle proves which link offered this destination.
export async function recordSmartLinkTap(request: NextRequest, body: unknown) {
  const parsed = tap.safeParse(body);
  if (!parsed.success || isSmartLinkCrawler(detectBot(request, '/api/track')))
    return false;
  const { smartLinkViewId: eventId, target: provider } = parsed.data;
  const [link] = await db
    .select({ code: smartLinks.code, providers: smartLinks.providers })
    .from(views)
    .innerJoin(
      smartLinks,
      eq(smartLinks.code, drizzleSql`${views.properties}->>'code'`)
    )
    .where(and(eq(views.id, eventId), eq(views.eventName, 'smart_link_viewed')))
    .limit(1);
  if (!link?.providers.some(item => item.key === provider)) return false;
  await trackServerEvent(
    'smart_link_destination_clicked',
    { code: link.code, eventId, provider },
    undefined,
    { eventIdentity: `link:${eventId}:${provider}` }
  );
  return true;
}
