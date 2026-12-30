// Email builders return HTML and text for a mail client. Server jobs, webhooks
// and actions call them; no page draws them, so following their imports lands
// on an unrelated screen. tests/unit/lib/email/email-layout-guard.test.ts
// builds each one, and its pull request carries 390/640 light/dark renders.
//
// Not listed: release-day-notification.ts has its own story, and
// personalization.ts also feeds the chat greeting (JOV-17955).
export const EMAIL_BUILDER_FILES = [
  'apps/web/lib/email/layout.ts',
  'apps/web/lib/email/legal-footer.ts',
  'apps/web/lib/email/lifecycle/templates.ts',
  'apps/web/lib/email/theme.ts',
  'apps/web/lib/email/templates/auth-otp.ts',
  'apps/web/lib/email/templates/billing-identity.ts',
  'apps/web/lib/email/templates/changelog-verify.ts',
  'apps/web/lib/email/templates/dsp-bio-update.ts',
  'apps/web/lib/email/templates/fan-subscription.ts',
  'apps/web/lib/email/templates/founder-alert.ts',
  'apps/web/lib/email/templates/founder-welcome.ts',
  'apps/web/lib/email/templates/payment-failed.ts',
  'apps/web/lib/email/templates/payment-recovered.ts',
  'apps/web/lib/email/templates/promo-download-otp.ts',
  'apps/web/lib/email/templates/promo-download-thank-you.ts',
  'apps/web/lib/email/templates/subscription-receipt.ts',
  'apps/web/lib/email/templates/tip-thank-you.ts',
  'apps/web/lib/email/templates/verification-approved.ts',
  'apps/web/lib/verification/notifications.ts',
  'apps/web/lib/waitlist/invite.ts',
  'apps/web/lib/waitlist/winback.ts',
];
