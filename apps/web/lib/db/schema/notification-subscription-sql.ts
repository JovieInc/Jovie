import { sql as drizzleSql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { notificationSubscriptions } from './analytics';

/**
 * SQL condition: the fan subscription with this id is an SMS subscription.
 * The release sender fails a stuck SMS row instead of re-sending it, since a
 * text may already be out (fan-notification-send TLA-ts model).
 */
export function isSmsSubscriptionSql(subscriptionId: unknown) {
  return drizzleSql`exists (select 1 from notification_subscriptions ns where ns.id = ${subscriptionId} and ns.channel = 'sms')`;
}

/**
 * Until a fan confirms, the newest song and link win. After that the row keeps
 * what brought them in, so a later post never claims an existing fan.
 */
const untilConfirmed = (column: AnyPgColumn) =>
  drizzleSql`CASE WHEN ${notificationSubscriptions.confirmedAt} IS NULL THEN COALESCE(excluded.${drizzleSql.identifier(column.name)}, ${column}) ELSE ${column} END`;

export const joinSourceOnConflict = () => ({
  sourceObjectType: untilConfirmed(notificationSubscriptions.sourceObjectType),
  sourceObjectId: untilConfirmed(notificationSubscriptions.sourceObjectId),
  sourceLinkId: untilConfirmed(notificationSubscriptions.sourceLinkId),
});
