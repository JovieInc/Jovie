import 'server-only';

import { and, asc, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { db } from '@/lib/db';
import { approvalQueueItems } from '@/lib/db/schema/approval-queue';
import { OVIE_FOUNDER_QUEUE } from './queue-types';

/** An ask that has waited this long gets one text from Summer (Tim, 2026-12-24, JOV-17685). */
export const INBOX_WAITING_AFTER_MS = 15 * 60_000;
const INBOX_WAITING_LIMIT = 50;
const JOVIE_ORIGIN = 'https://jov.ie';

export interface InboxWaitingItem {
  readonly id: string;
  readonly source: string;
  readonly ask: string;
  readonly deepLink: string;
  readonly openedAt: string;
}

/**
 * Open founder asks that have waited at least 15 minutes, oldest first.
 * Decided, superseded and expired items are never returned, so Summer never
 * texts about an ask Tim already answered.
 */
export async function listFounderAsksWaiting(
  now: Date
): Promise<InboxWaitingItem[]> {
  const rows = await db
    .select({
      id: approvalQueueItems.id,
      source: approvalQueueItems.source,
      title: approvalQueueItems.title,
      deepLink: approvalQueueItems.deepLink,
      createdAt: approvalQueueItems.createdAt,
    })
    .from(approvalQueueItems)
    .where(
      and(
        eq(approvalQueueItems.workspace, OVIE_FOUNDER_QUEUE.workspace),
        eq(
          approvalQueueItems.recipientUserId,
          OVIE_FOUNDER_QUEUE.recipientUserId
        ),
        eq(approvalQueueItems.state, 'open'),
        lte(
          approvalQueueItems.createdAt,
          new Date(now.getTime() - INBOX_WAITING_AFTER_MS)
        ),
        or(
          isNull(approvalQueueItems.expiresAt),
          gt(approvalQueueItems.expiresAt, now)
        )
      )
    )
    .orderBy(asc(approvalQueueItems.createdAt), asc(approvalQueueItems.id))
    .limit(INBOX_WAITING_LIMIT);

  return rows.map(row => ({
    id: row.id,
    source: row.source,
    ask: row.title.replace(/\s+/gu, ' ').trim().slice(0, 500),
    deepLink: `${JOVIE_ORIGIN}${row.deepLink}`,
    openedAt: row.createdAt.toISOString(),
  }));
}
