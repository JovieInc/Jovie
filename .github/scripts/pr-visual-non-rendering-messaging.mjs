// Email and SMS sending and webhooks.
export const MESSAGING_FILES = [
  'apps/web/app/api/webhooks/sms/route.ts',
  'apps/web/app/api/webhooks/resend/event-effects.ts',
  'apps/web/app/api/webhooks/resend/route.ts',
  // Email-signature icon key list and URL builder; the PNGs it names are
  // checked by tests/unit/lib/email-signature/social-icons.test.ts.
  'apps/web/lib/email-signature/social-icons.ts',
  // Address normalization and send-block predicates; no component, copy or
  // formatting for display (JOV-13012).
  'apps/web/lib/utils/email.ts',
  // Today email HTML and signed review links have no browser route.
  'apps/web/lib/content-universe/review-token.ts',
  'apps/web/lib/content-universe/today-email.ts',
  // The Resend send call (server-only): a send budget, no markup. The transport
  // timeout and gateway wiring unit tests prove it.
  'apps/web/lib/email/gateway/resend-transport.ts',
  // Email suppression rows: database reads and writes, no markup. Proved by
  // lib/notifications/suppression-renewal.test.ts (JOV-17916).
  'apps/web/lib/notifications/suppression.ts',
];
