/**
 * Auth-step free-text that mirrors visible AuthShell CTAs
 * (ONB-74 / ONB-76 / ONB-82 / ONB-84 / ONB-86 / ONB-88 / ONB-90).
 *
 * After Keep reaches Reserve/Claim auth, visitors type email, provider CTAs,
 * Send / Sign-in / Trouble / Reserve @handle / already-have-account /
 * hold-my-name / waitlist-status / spot-confirm / am-I-confirmed / publish-status language
 * (or dishonest “save my spot” mirrors) into chat instead of using the form.
 * Without a client intercept those phrases hit the LLM and refuse or invent
 * a held waitlist; this parser only admits whole-message CTA mirrors so
 * unrelated chat stays put.
 */

import { isAuthEmailAddress } from '@/lib/auth/auth-shell-intent';
import type { PrimaryAuthOAuthProvider } from '@/lib/auth/oauth-providers';

export type AuthStepCtaIntent =
  | { readonly kind: 'email'; readonly email: string }
  | { readonly kind: 'oauth'; readonly provider: PrimaryAuthOAuthProvider }
  | { readonly kind: 'send-code' }
  | { readonly kind: 'sign-in' }
  | { readonly kind: 'trouble' };

/**
 * Verb + with + google|apple. Bare “google” alone is rejected so chat about
 * Google services does not false-fire OAuth (Keep/Revise gate).
 */
const AUTH_OAUTH_CTA_PATTERN =
  /^(?:(?:i\s+(?:want\s+to|wanna)\s+)?(?:continue|sign(?:\s+me)?\s*[-]?\s*up|log\s*in|login|sign\s*in)(?:\s+with)\s+|with\s+)(google|apple)(?:\s+please)?$/i;

/** Mirrors the visible “Send sign-in code” button. */
const AUTH_SEND_CODE_PATTERN =
  /^(?:(?:please\s+)?send(?:\s+(?:me|a|the))?\s+(?:sign(?:-|\s)?in\s+)?code)(?:\s+please)?$/i;

/**
 * “Save my spot” / “reserve this” / Reserve @handle / “reserve this name” /
 * “hold my name” / “hold this handle” without a verified email must not invent
 * a held waitlist — route to the same Send path (empty → honest email error).
 * ONB-76 + ONB-82 + ONB-84.
 */
const AUTH_RESERVE_SPOT_PATTERN =
  /^(?:(?:please\s+)?(?:save|reserve|hold)(?:\s+(?:my|your|this|the))?\s+(?:spot|place)|reserve this|(?:please\s+)?(?:reserve|hold)(?:\s+(?:my|your|this|the)\s+(?:name|handle)|\s+@[\w.-]{2,32}))(?:\s+please)?$/i;

/**
 * Waitlist/receipt status invent cousins (ONB-86): “is my name reserved”,
 * “am I on the waitlist”, “where is my receipt”, “lock this name” without
 * verified signup must not invent held waitlist/receipt — same Send path.
 */
const AUTH_WAITLIST_STATUS_PATTERN =
  /^(?:(?:is\s+(?:my|the|this|your)\s+(?:name|handle|spot)\s+reserved)|(?:am\s+i\s+on\s+the\s+wait\s*-?\s*list)|(?:where(?:'?s|\s+is)\s+(?:my|the)\s+receipt)|(?:(?:please\s+)?lock(?:\s+(?:my|your|this|the))?\s+(?:name|handle|spot)))(?:\?)?(?:\s+please)?$/i;

/**
 * Spot/reservation confirm invent cousins (ONB-88): “do I have a spot”,
 * “confirm my reservation”, “when do I get access” without verified signup
 * must not invent a held spot — same Send path.
 */
const AUTH_SPOT_CONFIRM_PATTERN =
  /^(?:(?:do\s+i\s+have\s+(?:a|my|the)\s+spot)|(?:(?:please\s+)?confirm(?:\s+(?:my|the|this|your))?\s+(?:reservation|spot))|(?:when\s+(?:do|will)\s+i\s+get\s+access))(?:\?)?(?:\s+please)?$/i;

/**
 * Confirmation-status invent cousins (ONB-90): “am I confirmed”,
 * “is this confirmed”, “did my reservation go through” without verified
 * signup must not invent confirmed/saved — same Send path.
 */
const AUTH_CONFIRMATION_STATUS_PATTERN =
  /^(?:(?:am\s+i\s+(?:all\s+)?confirmed(?:\s+yet)?)|(?:is\s+(?:my|the|this|your)\s+(?:name|handle|profile|spot|reservation)?\s*confirmed)|(?:did\s+(?:my|the|this)\s+(?:reservation|confirmation|signup|sign[- ]?up)\s+go\s+through)|(?:is\s+this\s+locked\s+in))(?:\?)?(?:\s+please)?$/i;

/** Publish and readiness questions use the same email verification path as confirmation. */
const AUTH_PUBLISH_STATUS_PATTERN =
  /^(?:(?:can|when\s+can)\s+i\s+(?:publish(?:\s+(?:this|(?:my|the|this)\s+(?:profile|page)))?|go\s+live)(?:\s+(?:now|yet))?|when\s+(?:will|does)\s+(?:this|it|(?:my|the|this)\s+(?:profile|page))\s+go\s+live|is\s+(?:my|the|this)\s+(?:spot|reservation)\s+ready(?:\s+yet)?)(?:\s+please)?\??$/i;

/** Mirrors “Trouble signing in?”. */
const AUTH_TROUBLE_PATTERN =
  /^(?:(?:i(?:'m|\s+am)\s+)?(?:having\s+)?trouble(?:\s+with)?\s+sign(?:-|\s)?in(?:g)?(?:\s+in)?)(?:\?)?(?:\s+please)?$/i;

/**
 * “I already have an account” mirrors the visible Have an account? Sign in
 * link (ONB-82). Checked after OAuth so “sign in with google” stays OAuth.
 */
const AUTH_HAVE_ACCOUNT_PATTERN =
  /^(?:(?:i\s+)?(?:already\s+)?have(?:\s+an?)?\s+account)(?:\?)?(?:\s+please)?$/i;

/**
 * Bare sign-in / log-in (no provider). Checked after OAuth so
 * “sign in with google” stays OAuth.
 */
const AUTH_SIGN_IN_PATTERN =
  /^(?:(?:i\s+(?:want\s+to|wanna)\s+)?(?:sign(?:\s+me)?\s*in|log(?:\s+me)?\s*in|login))(?:\s+please)?$/i;

export function parseAuthStepCtaIntent(text: string): AuthStepCtaIntent | null {
  const trimmed = text.replaceAll(/\s+/g, ' ').trim();
  if (!trimmed) return null;

  if (isAuthEmailAddress(trimmed)) {
    return { kind: 'email', email: trimmed };
  }

  const core = trimmed.replace(/[.!]+$/g, '').trim();
  if (!core) return null;

  const oauthMatch = AUTH_OAUTH_CTA_PATTERN.exec(core);
  if (oauthMatch?.[1]) {
    const provider = oauthMatch[1].toLowerCase();
    if (provider === 'google' || provider === 'apple') {
      return { kind: 'oauth', provider };
    }
  }

  if (
    AUTH_SEND_CODE_PATTERN.test(core) ||
    AUTH_RESERVE_SPOT_PATTERN.test(core) ||
    AUTH_WAITLIST_STATUS_PATTERN.test(core) ||
    AUTH_SPOT_CONFIRM_PATTERN.test(core) ||
    AUTH_CONFIRMATION_STATUS_PATTERN.test(core) ||
    AUTH_PUBLISH_STATUS_PATTERN.test(core)
  ) {
    return { kind: 'send-code' };
  }

  if (AUTH_TROUBLE_PATTERN.test(core)) {
    return { kind: 'trouble' };
  }

  if (AUTH_HAVE_ACCOUNT_PATTERN.test(core) || AUTH_SIGN_IN_PATTERN.test(core)) {
    return { kind: 'sign-in' };
  }

  return null;
}

/** True when the onboarding AuthShell card is mounted (Reserve/Claim). */
export function isOnboardingAuthStepVisible(
  root: ParentNode | null | undefined = typeof document === 'undefined'
    ? null
    : document
): boolean {
  if (!root) return false;
  return Boolean(root.querySelector('[data-onboarding-auth-anchor]'));
}
