// Subscriber delivery, consent, and share ownership contracts have no markup.
export const CONTACT_ACCESS_FILES = [
  'apps/web/app/api/notifications/unsubscribe/route.ts',
  'apps/web/lib/cookies/registry.ts',
  'apps/web/lib/library/asset-share-public.server.ts',
  'apps/web/lib/library/asset-share.server.ts',
  'apps/web/lib/library/asset-share/route-helpers.server.ts',
  'apps/web/lib/notifications/domain.ts',
  'apps/web/lib/notifications/management-token.ts',
  'apps/web/lib/notifications/response.ts',
  'apps/web/lib/notifications/unsubscribe-authorization.ts',
  'apps/web/lib/validation/schemas/notifications.ts',
  // Release emails to fans: cron scheduling and sending, the monthly cap and
  // its counter table, the test sink, and server-event and privacy registries.
  // Only the crons and the email template consume them; no page renders them.
  'apps/web/app/api/cron/schedule-release-notifications/route.ts',
  'apps/web/app/api/cron/send-release-notifications/route.ts',
  'apps/web/lib/db/schema/sender.ts',
  'apps/web/lib/notifications/providers/recording-sink.ts',
  'apps/web/lib/notifications/quota.ts',
  'apps/web/lib/notifications/release-eligibility.ts',
  'apps/web/lib/notifications/release-email-cap.ts',
  'apps/web/lib/notifications/release-events.ts',
  'apps/web/lib/notifications/service.ts',
];
