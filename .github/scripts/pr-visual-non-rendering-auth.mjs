// Authentication sessions and routing data emit no markup.
//
// The CSP and security-header builders are folded in from
// pr-visual-non-rendering-security.mjs because they are non-rendering for
// the same reason: they return header strings on the request path. The
// aggregator sits at its size-500 ceiling, so the new list is spread here
// rather than there.
import { SECURITY_HEADER_FILES } from './pr-visual-non-rendering-security.mjs';

export const AUTH_DATA_FILES = [
  ...SECURITY_HEADER_FILES,
  'apps/web/lib/auth/agent-api-key.ts',
  'apps/web/lib/auth/api-key-plugin.ts',
  // JOV-16861: byte-level native session exchange and routing state.
  // The rendered Safari handback has its own exact visual capture route.
  'apps/web/app/api/auth/native/exchange/route.ts',
  // JOV-14474: email sync returns JSON only; outcome check is integration + unit.
  'apps/web/app/api/account/email/route.ts',
  'apps/web/lib/auth/routing-state.server.ts',
  'apps/web/lib/auth/better-auth.ts',
  'apps/web/lib/auth/profile-access.ts',
  // JOV-17551: the gate's verified-email row adoption is a DB write only; the
  // gate itself keeps the authenticated shell capture.
  'apps/web/lib/auth/adopt-existing-user.ts',
  'apps/web/lib/auth/rate-limit-rules.ts',
  // JOVI-191: the final-response decorator sets CSP and consent cookies on
  // an existing response; it renders nothing. The CSP policy suites cover it.
  'apps/web/lib/auth/final-response.ts',
  // JOV-230: the HUD gate returns a decision, never markup. The optional
  // hasSessionCookie short-circuit reuses the same cookie-presence check the
  // proxy runs, so a cookieless request is refused before any render path.
  'apps/web/lib/auth/hud.ts',
  // Better Auth secrets at rest: cipher helpers, the column allowlist and the
  // ba_* table definitions. Server data only; no component renders them.
  'apps/web/lib/auth/ba-token-encryption.ts',
  'apps/web/lib/auth/ba-secret-keys.ts',
  // Production auth canary OTP readback (DB read + decrypt); test harness
  // data only. production-auth-otp.test.ts covers it.
  'apps/web/lib/synthetic/production-auth-otp.ts',
  'apps/web/lib/auth/ba-secret-columns.ts',
  'apps/web/lib/db/schema/better-auth.ts',
  // JOV-17821: who is let in after the waitlist. JSON and rows only; the claim
  // route and paid-admission suites prove it. The /start UI keeps its capture.
  'apps/web/app/api/mobile/v1/profile/complete/route.ts',
  'apps/web/app/onboarding/actions/activate-trial.ts',
  'apps/web/app/api/onboarding/claim/route.ts',
  'apps/web/lib/onboarding/finished-interview.server.ts',
  'apps/web/lib/waitlist/approval.ts',
  'apps/web/lib/waitlist/paid-admission.ts',
  // JOV-17917: the send-code bot check reads a header and writes an analytics
  // row after the response; the token marker is a string. No markup.
  'apps/web/lib/auth/otp-send-bot-check.ts',
  'apps/web/lib/turnstile/unverified-token.ts',
];
