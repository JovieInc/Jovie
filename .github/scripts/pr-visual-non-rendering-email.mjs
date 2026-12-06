// Email code covered by functional tests. These paths do not render app pages.
export const EMAIL_SERVER_FILES = [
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
  'apps/web/lib/server-analytics-allowlist.ts',
  'apps/web/lib/server-analytics.ts',
  // Today email HTML and signed review links have no browser route in this slice.
  'apps/web/lib/content-universe/review-token.ts',
  'apps/web/lib/content-universe/today-email.ts',
];
