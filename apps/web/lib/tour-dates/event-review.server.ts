import 'server-only';

import { and, eq, ne } from 'drizzle-orm';
import { revalidateTag, updateTag } from 'next/cache';
import { CACHE_TAGS, createProfileTag } from '@/lib/cache/tags';
import { db } from '@/lib/db';
import { tourDates } from '@/lib/db/schema/tour';
import { trackServerEvent } from '@/lib/server-analytics';

export type EventActionResult =
  | { ok: true }
  | { ok: false; reason: 'not_found' | 'unauthorized' };

interface EventOwner {
  profileId: string;
  handle: string | null;
}

export function isValidEventId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    id
  );
}

export function invalidateEventsCache(
  owner: EventOwner,
  source: 'action' | 'route'
): void {
  // Next restricts updateTag to Server Actions. Expire immediately in routes.
  if (source === 'action') updateTag(CACHE_TAGS.DASHBOARD_DATA);
  else revalidateTag(CACHE_TAGS.DASHBOARD_DATA, { expire: 0 });
  if (owner.handle)
    revalidateTag(createProfileTag(owner.handle.toLowerCase()), 'max');
}

const trackingEvents = {
  confirmed: 'event_confirmed',
  rejected: 'event_rejected',
  pending: 'event_reject_undone',
} as const;

export async function reviewEvent(
  owner: EventOwner,
  id: string,
  status: keyof typeof trackingEvents,
  source: 'action' | 'route'
): Promise<EventActionResult> {
  if (!isValidEventId(id)) return { ok: false, reason: 'not_found' };
  const owned = and(
    eq(tourDates.id, id),
    eq(tourDates.profileId, owner.profileId)
  );
  const now = new Date();
  // The guarded UPDATE chooses the only request that may track and invalidate,
  // even if two requests race. Undo remains restricted to a rejected date.
  const [changed] = await db
    .update(tourDates)
    .set({
      confirmationStatus: status,
      reviewedAt: status === 'pending' ? null : now,
      updatedAt: now,
    })
    .where(
      and(
        owned,
        status === 'pending'
          ? eq(tourDates.confirmationStatus, 'rejected')
          : ne(tourDates.confirmationStatus, status)
      )
    )
    .returning({ id: tourDates.id });

  if (!changed) {
    if (status !== 'pending') {
      const [duplicate] = await db
        .select({ id: tourDates.id })
        .from(tourDates)
        .where(and(owned, eq(tourDates.confirmationStatus, status)));
      if (duplicate) return { ok: true };
    }
    return { ok: false, reason: 'not_found' };
  }
  await trackServerEvent(trackingEvents[status], {
    profileId: owner.profileId,
    eventId: id,
  });
  invalidateEventsCache(owner, source);
  return { ok: true };
}
