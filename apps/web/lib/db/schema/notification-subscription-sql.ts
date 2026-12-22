import { sql as drizzleSql } from 'drizzle-orm';

/**
 * SQL condition: the fan subscription with this id is an SMS subscription.
 * The release sender fails a stuck SMS row instead of re-sending it, since a
 * text may already be out (fan-notification-send TLA-ts model).
 */
export function isSmsSubscriptionSql(subscriptionId: unknown) {
  return drizzleSql`exists (select 1 from notification_subscriptions ns where ns.id = ${subscriptionId} and ns.channel = 'sms')`;
}
