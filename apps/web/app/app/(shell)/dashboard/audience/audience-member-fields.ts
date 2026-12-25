import { sql as drizzleSql } from 'drizzle-orm';
import { audienceMembers } from '@/lib/db/schema/analytics';
import type { AudienceMemberColumnAvailability } from './audience-data';

/**
 * Build select fields for member query
 */
export function buildMemberSelectFields(
  includeDetails: boolean,
  columns: AudienceMemberColumnAvailability
) {
  return {
    id: audienceMembers.id,
    type: audienceMembers.type,
    displayName: audienceMembers.displayName,
    visits: audienceMembers.visits,
    engagementScore: audienceMembers.engagementScore,
    intentLevel: audienceMembers.intentLevel,
    geoCity: audienceMembers.geoCity,
    geoCountry: audienceMembers.geoCountry,
    deviceType: audienceMembers.deviceType,
    latestActions: includeDetails
      ? audienceMembers.latestActions
      : drizzleSql<unknown[]>`ARRAY[]::jsonb[]`.as('latest_actions'),
    referrerHistory: includeDetails
      ? audienceMembers.referrerHistory
      : drizzleSql<unknown[]>`ARRAY[]::jsonb[]`.as('referrer_history'),
    utmParams: audienceMembers.utmParams,
    email: audienceMembers.email,
    phone: audienceMembers.phone,
    spotifyConnected: audienceMembers.spotifyConnected,
    purchaseCount: audienceMembers.purchaseCount,
    ltvMerchSalesCents: drizzleSql<number>`0`.as('ltv_merch_sales_cents'),
    ltvTicketSalesCents: drizzleSql<number>`0`.as('ltv_ticket_sales_cents'),
    tags: audienceMembers.tags,
    lastSeenAt: audienceMembers.lastSeenAt,
    hasActiveAlerts: columns.hasActiveAlerts
      ? audienceMembers.hasActiveAlerts
      : drizzleSql<boolean>`false`.as('has_active_alerts'),
    activeAlertChannels: columns.activeAlertChannels
      ? audienceMembers.activeAlertChannels
      : drizzleSql<unknown[]>`'[]'::jsonb`.as('active_alert_channels'),
    lastAlertConfirmedAt: columns.lastAlertConfirmedAt
      ? audienceMembers.lastAlertConfirmedAt
      : drizzleSql<Date | null>`NULL::timestamp`.as('last_alert_confirmed_at'),
  };
}
